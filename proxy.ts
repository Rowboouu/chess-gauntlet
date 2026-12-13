import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function isPathOrChild(pathname: string, path: string) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

function loginRedirect(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  if (request.nextUrl.pathname !== "/") {
    url.searchParams.set(
      "next",
      request.nextUrl.pathname + request.nextUrl.search,
    );
  }
  return NextResponse.redirect(url);
}

function onlineUnavailable(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/online-unavailable", request.url));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function isOnlineAvailable(supabaseUrl: string, supabaseAnonKey: string) {
  try {
    const response = await fetch(new URL("auth/v1/health", `${supabaseUrl.replace(/\/$/, "")}/`), {
      headers: { apikey: supabaseAnonKey },
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // These routes are intentionally independent of Supabase. In particular,
  // local play and PGN review must work when the online service is unconfigured.
  if (
    pathname === "/" ||
    isPathOrChild(pathname, "/local") ||
    pathname === "/review" ||
    pathname === "/online-unavailable" ||
    pathname === "/login" ||
    pathname === "/auth/callback"
  ) {
    return NextResponse.next();
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (pathname === "/online" && (!supabaseUrl || !supabaseAnonKey || !await isOnlineAvailable(supabaseUrl, supabaseAnonKey))) {
    return onlineUnavailable(request);
  }
  if (!supabaseUrl || !supabaseAnonKey) return loginRedirect(request);

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return loginRedirect(request);
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|stockfish|.*\\.(?:svg|png|jpg|jpeg|gif|webp|wasm|js)$).*)",
  ],
};
