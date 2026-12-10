import { cookies } from "next/headers";
import { SESSION_COOKIE, OPEN_USER, loginEnabled, verifySession, type SessionUser } from "./auth";
import { env } from "./env";

/** Utilisateur connecté (côté serveur). */
export async function getUser(): Promise<SessionUser | null> {
  if (!loginEnabled()) return OPEN_USER;
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value, env.sessionSecret);
}
