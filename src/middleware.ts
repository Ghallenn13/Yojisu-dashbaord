import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, loginEnabled, sessionKey, verifySession } from "@/lib/auth";

// /api/cron/daily et /api/cron/labo ont leur propre vérification (Vercel Cron).
const PUBLIC = ["/login", "/api/login", "/api/cron/daily", "/api/cron/labo", "/manifest.webmanifest", "/sw.js", "/icon-192.png", "/icon-512.png", "/favicon.ico"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!loginEnabled()) {
    if (pathname === "/login") {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }
  if (PUBLIC.some((p) => pathname === p) || pathname.startsWith("/_next")) return NextResponse.next();

  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionKey());
  if (!user) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  res.headers.set("x-hub-user", user.id);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
