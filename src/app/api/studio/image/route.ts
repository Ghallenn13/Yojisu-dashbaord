import { getUser } from "@/lib/session";

// Relais des photos d'un site fournisseur : le navigateur peut ainsi les retravailler (sinon bloqué par le site d'origine).
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return new Response("Non connecté", { status: 401 });
  const raw = new URL(req.url).searchParams.get("url") ?? "";
  let target: URL;
  try {
    target = new URL(raw);
    if (!/^https?:$/.test(target.protocol)) throw new Error();
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.|\[?::1)/i.test(target.hostname)) throw new Error();
  } catch {
    return new Response("Lien invalide", { status: 400 });
  }
  const res = await fetch(target, { headers: { "User-Agent": "Mozilla/5.0 (YojisuHub)" } });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return new Response("Image introuvable", { status: 502 });
  const buf = await res.arrayBuffer();
  if (buf.byteLength > 15_000_000) return new Response("Image trop lourde", { status: 413 });
  return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400" } });
}
