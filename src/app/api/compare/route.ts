import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { readInvoiceLines } from "@/lib/connectors/google";

// Compare deux fournisseurs sur les produits achetés chez les deux.
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.sheet()) return NextResponse.json({ suppliers: [], rows: [], warning: "Feuille des factures pas encore connectée." });

  const p = new URL(req.url).searchParams;
  const months = Number(p.get("months") ?? 3);
  const since = new Date(); since.setMonth(since.getMonth() - months);
  const lines = (await readInvoiceLines()).filter((l) => !l.date || new Date(l.date) >= since);
  const suppliers = [...new Set(lines.map((l) => l.supplier))].sort();
  const a = p.get("a") ?? suppliers[0];
  const b = p.get("b") ?? suppliers[1];

  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const last = (sup: string) => {
    const m = new Map<string, { price: number; qty: number; name: string }>();
    lines.filter((l) => l.supplier === sup).forEach((l) => {
      const k = norm(l.product); const cur = m.get(k);
      m.set(k, { price: l.unitPrice, qty: (cur?.qty ?? 0) + l.qty, name: l.product });
    });
    return m;
  };
  const A = last(a), B = last(b);
  const rows = [...A.keys()].filter((k) => B.has(k)).map((k) => {
    const pa = A.get(k)!, pb = B.get(k)!;
    const monthlyQty = (pa.qty + pb.qty) / Math.max(months, 1);
    const cheaper = pa.price === pb.price ? null : pa.price < pb.price ? a : b;
    return { product: pa.name, priceA: pa.price, priceB: pb.price, cheaper, savingPerMonth: Math.abs(pa.price - pb.price) * monthlyQty };
  });
  return NextResponse.json({ suppliers, a, b, rows, totalSaving: rows.reduce((s, r) => s + r.savingPerMonth, 0) });
}
