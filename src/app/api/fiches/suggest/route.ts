import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected, env } from "@/lib/env";
import { claude, extractJson } from "@/lib/claude";
import { invoicePrices } from "@/lib/fichesData";
import type { FicheLine } from "@/lib/fiches";

export const maxDuration = 120;

/** Premier jet des ingrédients et grammages d'un plat, relié aux produits des factures. À corriger par Raphaël. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });
  const { dish, hint } = (await req.json().catch(() => ({}))) as { dish?: string; hint?: string };
  if (!dish) return NextResponse.json({ error: "Plat manquant" }, { status: 400 });
  const prices = await invoicePrices().catch(() => ({}));
  const catalog = Object.entries(prices).slice(0, 600).map(([k, p]) => `${k} | ${p.unit} | ${p.price} €`).join("\n");
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: 2500,
    system: "Tu aides le chef du restaurant japonais Yojis'u (Aix-en-Provence) à chiffrer ses plats. Tu proposes une liste d'ingrédients et des grammages réalistes pour UNE portion servie, que le chef corrigera. Réponds uniquement en JSON.",
    messages: [{ role: "user", content: `Plat : ${dish}${hint ? `\nPrécisions du chef : ${hint}` : ""}\n\nProduits achetés (clé fournisseur|produit | unité facturée | prix HT) :\n${catalog || "(aucune facture lue)"}\n\nPour chaque ingrédient : name (court, en français), qty (nombre), unit (g, ml ou pièce), baseUnit (kg pour g, L pour ml, pièce pour pièce), product (la clé exacte d'un produit ci-dessus s'il correspond, sinon absent), packSize (contenance de l'unité facturée de ce produit dans l'unité de base, ex. sac de 10 kg → 10, bidon de 18 L → 18, 1 si le prix est déjà au kg/L/pièce), note ("sous-recette" pour une préparation maison comme un bouillon ou une sauce). JSON : {"lines":[...],"remarque":"une phrase"}` }],
  });
  const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  try {
    const out = extractJson<{ lines: FicheLine[]; remarque?: string }>(text);
    const lines = (out.lines ?? []).map((l) => ({ ...l, product: l.product && (prices as Record<string, unknown>)[l.product] ? l.product : undefined }));
    return NextResponse.json({ lines, remarque: out.remarque ?? "" });
  } catch {
    return NextResponse.json({ error: "Proposition illisible, réessaie." }, { status: 500 });
  }
}
