import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected, env } from "@/lib/env";
import { claude, extractJson } from "@/lib/claude";

export const maxDuration = 60;

type Line = { product: string; qty: number; unitPriceHT: number; category: "alcool" | "epicerie" | "vaisselle" | "autre"; vat: number; subtitle: string };

/** Règle de prix boutique : HT × 2,3 (alcools × 1,7) + TVA, arrondi au dixième. */
function salePrice(l: Line): number {
  const coef = l.category === "alcool" ? 1.7 : 2.3;
  return Math.round(l.unitPriceHT * coef * (1 + l.vat / 100) * 10) / 10;
}

// Arrivage boutique : lit la facture (PDF ou photo) et prépare les lignes d'étiquettes.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });

  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const media = isPdf
    ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data } }
    : { type: "image" as const, source: { type: "base64" as const, media_type: (file.type || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp", data } };

  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: 4000,
    system: "Tu lis les factures fournisseurs de la boutique Yojis'u (vaisselle, épicerie et alcools japonais). Tu recopies fidèlement les lignes, sans rien inventer. Réponds uniquement en JSON.",
    messages: [{
      role: "user",
      content: [
        media,
        { type: "text", text: 'Liste chaque article : [{"product":"","qty":0,"unitPriceHT":0,"category":"alcool|epicerie|vaisselle|autre","vat":5.5 ou 20,"subtitle":"sous-titre court et vendeur pour l\'étiquette (6 mots max)"}]. TVA : 5.5 pour l\'alimentaire sans alcool, 20 sinon.' },
      ],
    }],
  });
  try {
    const lines = extractJson<Line[]>(res.content.map((c) => (c.type === "text" ? c.text : "")).join(""));
    return NextResponse.json({ lines: lines.map((l) => ({ ...l, salePriceTTC: salePrice(l) })) });
  } catch {
    return NextResponse.json({ error: "Facture illisible, réessaie avec un meilleur scan." }, { status: 500 });
  }
}
