import { NextResponse } from "next/server";
import { parseUsers, passwordOnly, sessionKey, signSession, SESSION_COOKIE, type SessionUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { kvGet, kvSet } from "@/lib/store";

const MAX_FAILS = 8; // essais ratés autorisés par appareil / réseau…
const WINDOW_MS = 15 * 60 * 1000; // …sur 15 minutes

/** Comparaison à temps constant. */
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export async function POST(req: Request) {
  const { id, password } = (await req.json().catch(() => ({}))) as { id?: string; password?: string };
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnu";
  const failKey = `login:fails:${ip}`;
  const fails = (await kvGet<number[]>(failKey, [])).filter((t) => Date.now() - t < WINDOW_MS);
  if (fails.length >= MAX_FAILS) return NextResponse.json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, { status: 429 });

  let user: SessionUser | null = null;
  if (passwordOnly()) {
    if (same(String(password ?? ""), process.env.HUB_PASSWORD ?? "")) user = { id: "raphael", role: "admin" };
  } else {
    if (!env.sessionSecret || env.sessionSecret.length < 32) return NextResponse.json({ error: "SESSION_SECRET manquant ou trop court (32 caractères minimum)." }, { status: 500 });
    const u = parseUsers(env.users).find((x) => x.id.toLowerCase() === String(id ?? "").trim().toLowerCase() && same(x.password, String(password ?? "")));
    if (u) user = { id: u.id, role: u.role };
  }

  if (!user) {
    await kvSet(failKey, [...fails, Date.now()]);
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ error: passwordOnly() ? "Mot de passe incorrect." : "Identifiant ou mot de passe incorrect." }, { status: 401 });
  }
  if (fails.length) await kvSet(failKey, []);
  const token = await signSession(user, sessionKey());
  const res = NextResponse.json({ ok: true });
  // Reste connecté 90 jours sur cet appareil.
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 90 });
  return res;
}
