// Sessions signées (HMAC SHA-256) — compatible middleware (Edge) et Node.
export type Role = "admin" | "direction" | "comptable";
export type SessionUser = { id: string; role: Role; open?: boolean };

/** Protection par mot de passe seul : variable HUB_PASSWORD dans Vercel.
 *  (HUB_LOGIN=on garde l'ancien mode identifiant + mot de passe.) Sans l'une ni l'autre, le hub est ouvert. */
export const passwordOnly = () => !!process.env.HUB_PASSWORD && process.env.HUB_LOGIN !== "on";
export const loginEnabled = () => !!process.env.HUB_PASSWORD || process.env.HUB_LOGIN === "on";
/** Clé de signature des sessions. Elle inclut le mot de passe : le changer déconnecte tous les appareils. */
export const sessionKey = () => `${process.env.SESSION_SECRET ?? ""}|${process.env.HUB_PASSWORD ?? ""}|yojisu-hub`;
export const OPEN_USER: SessionUser = { id: "raphael", role: "admin", open: true };

export const SESSION_COOKIE = "yojisu_session";

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  arr.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): string {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  return atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export function parseUsers(raw: string): Array<SessionUser & { password: string }> {
  return raw
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean)
    .map((e) => {
      const [id, password, role] = e.split(":");
      const r: Role = role === "admin" || role === "comptable" ? role : "direction";
      return { id, password, role: r };
    })
    .filter((u) => u.id && u.password);
}

export async function signSession(user: SessionUser, secret: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ ...user, exp: Date.now() + 1000 * 60 * 60 * 24 * 90 })));
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function verifySession(token: string | undefined, secret: string): Promise<SessionUser | null> {
  if (!token || !secret) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = await hmac(secret, payload);
  if (expected !== sig) return null;
  try {
    const data = JSON.parse(fromB64url(payload));
    if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
    return { id: data.id, role: data.role };
  } catch {
    return null;
  }
}

/** Modules qu'un rôle peut voir. */
export function canSee(role: Role, moduleId: string): boolean {
  if (role === "comptable") return ["accueil", "ventes", "achats", "stocks"].includes(moduleId);
  if (role === "direction") return moduleId !== "parametres";
  return true;
}
