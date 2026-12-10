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
  // Dernier prix connu par produit, et nombre d'achats sur la période.
  const last = (sup: string) => {
    const m = new Map<string, { price: number; count: number; name: string }>();
    [...lines].filter((l) => l.supplier === sup).sort((x, y) => x.date.localeCompare(y.date)).forEach((l) => {
      const k = norm(l.product); const cur = m.get(k);
      m.set(k, { price: l.unitPrice, count: (cur?.count ?? 0) + 1, name: l.product });
    });
    return m;
  };
  const A = last(a), B = last(b);
  const rows = [...A.keys()].filter((k) => B.has(k)).map((k) => {
    const pa = A.get(k)!, pb = B.get(k)!;
    const cheaper = pa.price === pb.price ? null : pa.price < pb.price ? a : b;
    // Estimation : une unité par achat, sur les achats faits chez le plus cher.
    const expensiveCount = cheaper === a ? pb.count : cheaper === b ? pa.count : 0;
    return { product: pa.name, priceA: pa.price, priceB: pb.price, cheaper, savingPerMonth: (Math.abs(pa.price - pb.price) * expensiveCount) / Math.max(months, 1) };
  });
  return NextResponse.json({ suppliers, a, b, rows, totalSaving: rows.reduce((s, r) => s + r.savingPerMonth, 0) });
}
