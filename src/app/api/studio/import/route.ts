import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { ask, extractJson } from "@/lib/claude";

export const maxDuration = 60;

// Import d'une fiche produit depuis le site d'un fournisseur (ex. CNB Oriental) :
// récupère les photos et le texte de la page, puis réécrit la fiche au style Yojis'u.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { url } = (await req.json()) as { url: string };
  let target: URL;
  try {
    target = new URL(url);
    if (!/^https?:$/.test(target.protocol)) throw new Error();
    // Pas d'adresses internes (sécurité).
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.|\[?::1)/i.test(target.hostname)) throw new Error();
  } catch {
    return NextResponse.json({ error: "Lien invalide" }, { status: 400 });
  }

  const res = await fetch(target, { headers: { "User-Agent": "Mozilla/5.0 (YojisuHub)" } });
  if (!res.ok) return NextResponse.json({ error: `La page a répondu ${res.status}` }, { status: 502 });
  const html = (await res.text()).slice(0, 600_000);

  // Photos : og:image + images produit de la page (dédoublonnées, liens absolus).
  const imgs = new Set<string>();
  for (const m of html.matchAll(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi)) imgs.add(m[1]);
  for (const m of html.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi)) imgs.add(m[1]);
  const images = [...imgs]
    .map((s) => { try { return new URL(s, target).toString(); } catch { return ""; } })
    .filter((s) => s && !/logo|icon|sprite|placeholder|payment/i.test(s))
    .slice(0, 12);

  const text = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 12_000);

  if (!connected.claude()) return NextResponse.json({ images, sheet: null, warning: "Clé API Claude non configurée : texte non réécrit." });

  const system = "Tu rédiges les fiches produits de la boutique Yojis'u (vaisselle et épicerie japonaises, Aix-en-Provence), ton chaleureux et précis. Tu n'inventes aucune caractéristique : si une info manque, mets [à confirmer]. Réponds uniquement en JSON.";
  const prompt = `Voici le texte d'une page produit fournisseur :\n${text}\n\nRends : {"title":"","description":"","ean":"","dimensions":"","material":"","origin":"","care":"","seo":""}`;
  try {
    const sheet = extractJson<Record<string, string>>(await ask(system, prompt, 1500));
    return NextResponse.json({ images, sheet });
  } catch {
    return NextResponse.json({ images, sheet: null, warning: "Réécriture impossible, réessaie." });
  }
}
