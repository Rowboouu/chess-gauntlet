/**
 * Thin wrapper around a Stockfish UCI engine running in a Web Worker.
 *
 * We load the single-threaded WASM build from /public/stockfish so the app
 * needs no cross-origin-isolation headers (SharedArrayBuffer-free) — which
 * keeps Vercel deployment trivial. Difficulty is applied per move via
 * "Skill Level" plus a movetime / depth cap (see lib/bots.ts).
 *
 * This is browser-only — instantiate it from a Client Component / hook.
 */

export interface ThinkOptions {
  skill: number; // 0-20
  movetimeMs: number;
  depth?: number;
}

export interface AnalysisOptions {
  depth?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AnalysisResult {
  score: { type: "cp" | "mate"; value: number } | null;
  bestMove: string | null;
}

export class StockfishEngine {
  private worker: Worker | null = null;
  private ready: Promise<void>;
  private resolveReady!: () => void;

  constructor(scriptUrl = "/stockfish/stockfish-18-lite-single.js") {
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve;
    });

    if (typeof window === "undefined") return;

    this.worker = new Worker(scriptUrl);
    this.worker.onmessage = (e: MessageEvent) => {
      const line = typeof e.data === "string" ? e.data : e.data?.data ?? "";
      if (line === "uciok") {
        this.send("isready");
      } else if (line === "readyok") {
        this.resolveReady();
      }
    };

    this.send("uci");
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd);
  }

  /** Resolves once the engine has handshaked (uciok → readyok). */
  whenReady() {
    return this.ready;
  }

  /**
   * Ask the engine for its best move from a FEN at the given strength.
   * Resolves with a move in UCI long-algebraic form, e.g. "e2e4" / "e7e8q".
   */
  async bestMove(fen: string, opts: ThinkOptions): Promise<string> {
    await this.ready;
    if (!this.worker) throw new Error("Stockfish worker unavailable");

    const skill = Math.max(0, Math.min(20, Math.round(opts.skill)));
    this.send(`setoption name Skill Level value ${skill}`);
    this.send(`position fen ${fen}`);

    const goCmd = opts.depth
      ? `go depth ${opts.depth} movetime ${opts.movetimeMs}`
      : `go movetime ${opts.movetimeMs}`;

    return new Promise<string>((resolve, reject) => {
      const worker = this.worker!;
      const onMessage = (e: MessageEvent) => {
        const line = typeof e.data === "string" ? e.data : e.data?.data ?? "";
        if (typeof line === "string" && line.startsWith("bestmove")) {
          worker.removeEventListener("message", onMessage);
          const move = line.split(" ")[1];
          if (!move || move === "(none)") {
            reject(new Error("Engine returned no move"));
          } else {
            resolve(move);
          }
        }
      };
      worker.addEventListener("message", onMessage);
      this.send(goCmd);
    });
  }

  /** Analyze a position and return the latest UCI score and best move. */
  async analyze(fen: string, opts: AnalysisOptions = {}): Promise<AnalysisResult> {
    const worker = this.worker;
    if (!worker) throw new Error("Stockfish worker unavailable");
    if (opts.signal?.aborted) throw new DOMException("Analysis cancelled", "AbortError");
    const timeoutMs = opts.timeoutMs ?? 30_000;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let rejectCancelled!: (reason: Error) => void;
    const cancelled = new Promise<never>((_, reject) => { rejectCancelled = reject; });
    const onReadyAbort = () => rejectCancelled(new DOMException("Analysis cancelled", "AbortError"));
    opts.signal?.addEventListener("abort", onReadyAbort, { once: true });
    try {
      await Promise.race([
        this.ready,
        cancelled,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Stockfish did not become ready in time")), timeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
      opts.signal?.removeEventListener("abort", onReadyAbort);
    }
    if (opts.signal?.aborted) throw new DOMException("Analysis cancelled", "AbortError");

    return new Promise<AnalysisResult>((resolve, reject) => {
      let settled = false;
      let latestScore: AnalysisResult["score"] = null;
      const timer = setTimeout(() => finish(new Error("Stockfish analysis timed out")), timeoutMs);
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
        finish(new DOMException("Analysis cancelled", "AbortError"));
      };
      const onError = () => finish(new Error("Stockfish worker failed"));
      const onMessage = (event: MessageEvent) => {
        const line = typeof event.data === "string" ? event.data : event.data?.data ?? "";
        if (typeof line !== "string") return;
        const score = line.match(/\bscore (cp (-?\d+)|mate (-?\d+))/);
        if (score) latestScore = score[3]
          ? { type: "cp", value: Number(score[3]) }
          : { type: "mate", value: Number(score[4]) };
        if (line.startsWith("bestmove")) {
          const bestMove = line.split(" ")[1];
          finish(undefined, { score: latestScore, bestMove: bestMove && bestMove !== "(none)" ? bestMove : null });
        }
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      opts.signal?.addEventListener("abort", onAbort, { once: true });
      this.send(`position fen ${fen}`);
      this.send(`go depth ${Math.max(1, Math.min(30, opts.depth ?? 12))}`);
    });
  }

  terminate() {
    this.send("quit");
    this.worker?.terminate();
    this.worker = null;
  }
}
