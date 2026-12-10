import { NextResponse } from "next/server";
import { parseUsers, signSession, SESSION_COOKIE } from "@/lib/auth";
import { env } from "@/lib/env";

export async function POST(req: Request) {
  const { id, password } = (await req.json()) as { id?: string; password?: string };
  if (!env.sessionSecret || env.sessionSecret.length < 32) {
    return NextResponse.json({ error: "SESSION_SECRET manquant ou trop court (32 caractères minimum)." }, { status: 500 });
  }
  const user = parseUsers(env.users).find((u) => u.id.toLowerCase() === String(id ?? "").trim().toLowerCase() && u.password === password);
  if (!user) return NextResponse.json({ error: "Identifiant ou mot de passe incorrect." }, { status: 401 });

  const token = await signSession({ id: user.id, role: user.role }, env.sessionSecret);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  return res;
}
