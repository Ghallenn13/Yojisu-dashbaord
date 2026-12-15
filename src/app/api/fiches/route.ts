import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet, kvSet } from "@/lib/store";
import { fichesOverview } from "@/lib/fichesData";
import type { Fiche } from "@/lib/fiches";

export const maxDuration = 120;

// Fiches techniques. GET : plats vendus (30 j), fiches, prix des factures. PUT : enregistre une fiche. DELETE ?dish= : la supprime.
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const o = await fichesOverview();
    const products = Object.entries(o.prices).map(([key, p]) => ({ key, supplier: p.supplier, product: key.split("|").slice(1).join("|"), unit: p.unit, price: p.price, date: p.date })).sort((a, b) => a.product.localeCompare(b.product, "fr"));
    return NextResponse.json({ ...o, prices: o.prices, products });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Chargement impossible" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { fiche } = (await req.json().catch(() => ({}))) as { fiche?: Fiche };
  if (!fiche?.dish || !Array.isArray(fiche.lines)) return NextResponse.json({ error: "Fiche invalide" }, { status: 400 });
  const all = await kvGet<Record<string, Fiche>>("fiches", {});
  all[fiche.dish] = {
    dish: fiche.dish, portions: Math.max(1, Number(fiche.portions) || 1),
    lines: fiche.lines.filter((l) => l.name?.trim()).map((l) => ({ ...l, name: l.name.trim().slice(0, 80), qty: Number(l.qty) || 0, packSize: l.packSize ? Number(l.packSize) : undefined, manualPrice: l.manualPrice === undefined || l.manualPrice === null || (l.manualPrice as unknown) === "" ? undefined : Number(l.manualPrice) })),
    takeawayCost: Number(fiche.takeawayCost) || 0, tvaIn: Number(fiche.tvaIn) || 10, tvaOut: Number(fiche.tvaOut) || 5.5,
    priceOverride: fiche.priceOverride ? Number(fiche.priceOverride) : undefined,
    updatedAt: new Date().toISOString(), author: user.id,
  };
  await kvSet("fiches", all);
  return NextResponse.json({ ok: true, fiche: all[fiche.dish] });
}

export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const dish = new URL(req.url).searchParams.get("dish");
  if (!dish) return NextResponse.json({ error: "Plat manquant" }, { status: 400 });
  const all = await kvGet<Record<string, Fiche>>("fiches", {});
  delete all[dish];
  await kvSet("fiches", all);
  return NextResponse.json({ ok: true });
}
