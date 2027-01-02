import { NextResponse, type NextRequest } from "next/server";
import { access, COOKIE } from "@/lib/session";

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname === "/sign-in" || pathname === "/api/session") return NextResponse.next();
  const state = access(process.env, req.cookies.get(COOKIE)?.value);
  if (state === "open") return NextResponse.next();
  if (state === "not-set-up") return new NextResponse("This library has no password yet. Set TEAM_PASSWORD to at least 12 characters.", { status: 503 });
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const to = req.nextUrl.clone();
  to.pathname = "/sign-in";
  to.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(to);
}

// Everything except Next's own static files, and uploads: a proxy would cut large files off, so those routes check the session themselves.
export const config = { matcher: ["/((?!_next/static|icon\\.svg|api/games/[^/]+/files$|api/creators$).*)"] };
