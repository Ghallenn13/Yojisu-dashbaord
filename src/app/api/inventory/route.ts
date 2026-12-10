import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { readInvoiceLines } from "@/lib/connectors/google";
import { kvGet, kvSet, kvList } from "@/lib/store";

export type InvProduct = { product: string; supplier: string; unit: string; unitPrice: number; priceDate: string; source: string };
export type Inventory = { date: string; suppliers: string[]; author: string; lines: Array<InvProduct & { qty: number }> };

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
  const history = (await kvList<Inventory>("inventory:20")).map((h) => h.value).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  return NextResponse.json({ products, suppliers, history, warning });
}

/** Enregistre un inventaire, ou ajoute un produit à la main. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const body = await req.json();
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
