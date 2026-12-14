/** Browser wrapper for the single-threaded Stockfish UCI worker. */

export interface ThinkOptions {
  skill: number;
  movetimeMs: number;
  depth?: number;
  signal?: AbortSignal;
}

export interface AnalysisOptions {
  depth?: number;
  movetimeMs?: number;
  skill?: number;
  multiPv?: number;
  searchMoves?: string[];
  signal?: AbortSignal;
  timeoutMs?: number;
}

type EngineScore = { type: "cp" | "mate"; value: number };

export interface AnalysisLine {
  score: EngineScore;
  moves: string[];
}

export interface AnalysisResult {
  score: EngineScore | null;
  bestMove: string | null;
  lines: AnalysisLine[];
}

function abortError() {
  return new DOMException("Analysis cancelled", "AbortError");
}

export class StockfishEngine {
  private worker: Worker | null = null;
  private ready: Promise<void>;
  private resolveReady!: () => void;
  private startupError: Error | null = null;

  constructor(scriptUrl = "/stockfish/stockfish-18-lite-single.js") {
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve;
    });
    if (typeof window === "undefined") return;

    try {
      this.worker = new Worker(scriptUrl);
      this.worker.onmessage = (event: MessageEvent) => {
        const line = typeof event.data === "string" ? event.data : event.data?.data ?? "";
        if (line === "uciok") this.send("isready");
        else if (line === "readyok") this.resolveReady();
      };
      this.worker.onerror = () => {
        this.startupError = new Error("Stockfish worker failed to start");
        this.resolveReady();
      };
      this.send("uci");
    } catch (error) {
      this.startupError = error instanceof Error ? error : new Error("Stockfish worker unavailable");
      this.resolveReady();
    }
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  whenReady() {
    return this.ready;
  }

  async bestMove(fen: string, opts: ThinkOptions): Promise<string> {
    const result = await this.analyze(fen, {
      depth: opts.depth,
      movetimeMs: opts.movetimeMs,
      skill: opts.skill,
      signal: opts.signal,
      timeoutMs: Math.max(5000, opts.movetimeMs * 10),
    });
    if (!result.bestMove) throw new Error("Engine returned no move");
    return result.bestMove;
  }

  /** Analyze a FEN; searchMoves, when supplied, restricts the root move. */
  async analyze(fen: string, opts: AnalysisOptions = {}): Promise<AnalysisResult> {
    const worker = this.worker;
    if (!worker) throw new Error("Stockfish worker unavailable");
    if (opts.signal?.aborted) throw abortError();

    const timeoutMs = opts.timeoutMs ?? 5000;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    let removeReadyAbort: (() => void) | undefined;
    try {
      await Promise.race([
        this.ready,
        new Promise<never>((_, reject) => {
          readyTimer = setTimeout(() => reject(new Error("Stockfish startup timed out")), timeoutMs);
        }),
        new Promise<never>((_, reject) => {
          const onAbort = () => reject(abortError());
          opts.signal?.addEventListener("abort", onAbort, { once: true });
          removeReadyAbort = () => opts.signal?.removeEventListener("abort", onAbort);
        }),
      ]);
    } finally {
      if (readyTimer) clearTimeout(readyTimer);
      removeReadyAbort?.();
    }
    if (opts.signal?.aborted) throw abortError();
    if (this.startupError) throw this.startupError;

    const multiPv = Math.max(1, Math.min(256, Math.round(opts.multiPv ?? 1)));
    return new Promise<AnalysisResult>((resolve, reject) => {
      let settled = false;
      let latestScore: AnalysisResult["score"] = null;
      const linesByDepth = new Map<number, AnalysisLine[]>();
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        opts.signal?.removeEventListener("abort", onAbort);
      };
      const finish = (error?: Error, result?: AnalysisResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(result!);
      };
      const onAbort = () => {
        this.send("stop");
        finish(abortError());
      };
      const onError = () => finish(new Error("Stockfish worker failed"));
      const onMessage = (event: MessageEvent) => {
        const line = typeof event.data === "string" ? event.data : event.data?.data ?? "";
        if (typeof line !== "string") return;
        const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/);
        if (scoreMatch) {
          const score: EngineScore = { type: scoreMatch[1] === "cp" ? "cp" : "mate", value: Number(scoreMatch[2]) };
          const rank = Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1);
          if (rank === 1) latestScore = score;
          if (multiPv > 1 && !scoreMatch[3]) {
            const depth = line.match(/\bdepth (\d+)/);
            const variation = line.match(/\bpv (.+)$/);
            if (depth && variation) {
              const level = Number(depth[1]);
              const lines = linesByDepth.get(level) ?? [];
              lines[rank - 1] = { score, moves: variation[1].trim().split(/\s+/) };
              linesByDepth.set(level, lines);
            }
          }
        }
        if (line.startsWith("bestmove")) {
          const bestMove = line.split(/\s+/)[1];
          const batches = [...linesByDepth.entries()].sort(([left], [right]) => right - left)
            .map(([, lines]) => lines.filter(Boolean));
          const lineCount = Math.max(0, ...batches.map((lines) => lines.length));
          const lines = batches.find((batch) => batch.length === lineCount) ?? [];
          finish(undefined, { score: lines[0]?.score ?? latestScore, bestMove: bestMove && bestMove !== "(none)" ? bestMove : null, lines });
        }
      };
      const timer = setTimeout(() => {
        this.send("stop");
        finish(new Error("Stockfish analysis timed out"));
      }, timeoutMs);

      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      if (opts.skill !== undefined) {
        this.send(`setoption name Skill Level value ${Math.max(0, Math.min(20, Math.round(opts.skill)))}`);
      }
      this.send(`setoption name MultiPV value ${multiPv}`);
      this.send(`position fen ${fen}`);
      const depth = Math.max(1, Math.min(30, opts.depth ?? 12));
      const movetime = Math.max(1, Math.min(30_000, opts.movetimeMs ?? 100));
      const searchMoves = opts.searchMoves?.length ? ` searchmoves ${opts.searchMoves.join(" ")}` : "";
      const limit = opts.depth !== undefined
        ? `depth ${depth}${opts.movetimeMs !== undefined ? ` movetime ${movetime}` : ""}`
        : opts.movetimeMs !== undefined ? `movetime ${movetime}` : `depth ${depth}`;
      this.send(`go ${limit}${searchMoves}`);
    });
  }

  terminate() {
    this.send("quit");
    this.worker?.terminate();
    this.worker = null;
  }
}
