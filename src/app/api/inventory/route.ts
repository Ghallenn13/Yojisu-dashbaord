import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { readInvoiceLines, readInvoiceTotals } from "@/lib/connectors/google";
import { kvDelete, kvGet, kvSet, kvList } from "@/lib/store";

export type InvProduct = { product: string; supplier: string; unit: string; unitPrice: number; priceDate: string; source: string };
export type Inventory = { date: string; suppliers: string[]; author: string; lines: Array<InvProduct & { qty: number }>; file?: string };

/** Produits simples, avec le dernier prix connu, par fournisseur. */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const manual = await kvGet<InvProduct[]>("inventory:products", []);
  let fromInvoices: InvProduct[] = [];
  let warning: string | undefined;
  if (connected.sheet()) {
    const lines = await readInvoiceLines();
    const latest = new Map<string, InvProduct>();
    [...lines].sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => {
      latest.set(`${l.supplier}|${l.product}`, { product: l.product, supplier: l.supplier, unit: l.unit, unitPrice: l.unitPrice, priceDate: l.date, source: l.source });
    });
    fromInvoices = [...latest.values()];
  } else warning = "Feuille des factures pas encore connectée : seuls les produits ajoutés à la main apparaissent.";

  const map = new Map<string, InvProduct>();
  [...manual, ...fromInvoices].forEach((p) => map.set(`${p.supplier}|${p.product}`, p));
  const products = [...map.values()].sort((a, b) => a.supplier.localeCompare(b.supplier) || a.product.localeCompare(b.product));
  const suppliers = [...new Set(products.map((p) => p.supplier))];
  // Fournisseurs présents dans l'échéancier mais sans prix ligne par ligne (ex. glaces) : on les propose quand même.
  let otherSuppliers: string[] = [];
  if (connected.sheet()) {
    const since = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
    const totals = new Map<string, number>();
    for (const t of await readInvoiceTotals().catch(() => [])) if (t.date >= since && t.supplier) totals.set(t.supplier, (totals.get(t.supplier) ?? 0) + t.amountTTC);
    const known = new Set(suppliers.map((x) => x.toLowerCase()));
    otherSuppliers = [...totals.entries()].filter(([n]) => !known.has(n.toLowerCase())).sort((a, b) => b[1] - a[1]).map(([n]) => n);
  }
  const history = (await kvList<Inventory>("inventory:20")).map((h) => h.value).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40);
  return NextResponse.json({ products, suppliers, otherSuppliers, history, warning });
}

/** Enregistre un inventaire, ou ajoute un produit à la main. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const body = await req.json();
  if (Array.isArray(body.addProducts)) {
    // Produits lus sur une facture importée : ajoutés, ou prix mis à jour s'ils existent déjà.
    const list = await kvGet<InvProduct[]>("inventory:products", []);
    const map = new Map(list.map((p) => [`${p.supplier}|${p.product}`.toLowerCase(), p]));
    for (const p of body.addProducts as InvProduct[]) {
      if (!p.product || !p.supplier) continue;
      map.set(`${p.supplier}|${p.product}`.toLowerCase(), { product: p.product, supplier: p.supplier, unit: p.unit ?? "", unitPrice: Number(p.unitPrice) || 0, priceDate: p.priceDate || new Date().toISOString().slice(0, 10), source: p.source || "facture importée" });
    }
    await kvSet("inventory:products", [...map.values()]);
    return NextResponse.json({ ok: true });
  }
  if (body.addProduct) {
    const list = await kvGet<InvProduct[]>("inventory:products", []);
    list.push({ ...body.addProduct, unitPrice: Number(body.addProduct.unitPrice) || 0, priceDate: new Date().toISOString().slice(0, 10), source: "ajout manuel" });
    await kvSet("inventory:products", list);
    return NextResponse.json({ ok: true });
  }
  const inv: Inventory = { date: new Date().toISOString(), suppliers: body.suppliers ?? [], author: user.id, lines: body.lines ?? [] };
  await kvSet(`inventory:${inv.date}`, inv);
  return NextResponse.json({ ok: true, date: inv.date });
}

/** Supprime un inventaire enregistré (?date=). */
export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const date = new URL(req.url).searchParams.get("date");
  if (!date || !date.startsWith("20")) return NextResponse.json({ error: "Date manquante" }, { status: 400 });
  await kvDelete(`inventory:${date}`);
  return NextResponse.json({ ok: true });
}
