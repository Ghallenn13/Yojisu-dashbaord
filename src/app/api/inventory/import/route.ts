import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getUser } from "@/lib/session";
import { kvSet } from "@/lib/store";
import type { Inventory } from "../route";

// Inventaire rempli (Excel téléchargé depuis le hub, ou tableau avec les mêmes colonnes) → enregistré, daté.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const fd = await req.formData();
  const file = fd.get("file");
  const date = String(fd.get("date") || "") || new Date().toISOString().slice(0, 10);
  if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(await file.arrayBuffer()); } catch { return NextResponse.json({ error: "Fichier Excel illisible (.xlsx attendu)." }, { status: 400 }); }
  const ws = wb.worksheets[0];
  if (!ws) return NextResponse.json({ error: "Feuille vide" }, { status: 400 });
  const text = (v: unknown): string => {
    if (v == null) return "";
    if (typeof v === "object") { const o = v as { result?: unknown; text?: unknown; richText?: Array<{ text: string }> }; if (o.richText) return o.richText.map((r) => r.text).join(""); if (o.result !== undefined) return String(o.result); if (o.text !== undefined) return String(o.text); }
    return String(v);
  };
  const num = (v: unknown) => Number(text(v).replace(/[€\s ]/g, "").replace(",", ".")) || 0;
  // Ligne d'en-tête : celle qui contient « Produit » et « Quantité ».
  let headerRow = 0; const col: Record<string, number> = {};
  ws.eachRow((row, r) => {
    if (headerRow) return;
    const cells = (row.values as unknown[]).map((v) => text(v).toLowerCase().trim());
    if (cells.some((c) => c.startsWith("produit")) && cells.some((c) => c.startsWith("quantit"))) {
      headerRow = r;
      cells.forEach((c, i) => {
        if (c.startsWith("produit")) col.product = i;
        else if (c.startsWith("fournisseur")) col.supplier = i;
        else if (c.startsWith("unit")) col.unit = i;
        else if (c.startsWith("prix")) col.unitPrice = i;
        else if (c.startsWith("quantit")) col.qty = i;
        else if (c.startsWith("source")) col.source = i;
      });
    }
  });
  if (!headerRow) return NextResponse.json({ error: "Colonnes « Produit » et « Quantité » introuvables." }, { status: 400 });
  const lines: Inventory["lines"] = [];
  ws.eachRow((row, r) => {
    if (r <= headerRow) return;
    const v = row.values as unknown[];
    const product = text(v[col.product]).trim();
    if (!product || /^total$/i.test(product)) return;
    lines.push({ product, supplier: col.supplier ? text(v[col.supplier]).trim() : "", unit: col.unit ? text(v[col.unit]).trim() : "", unitPrice: col.unitPrice ? num(v[col.unitPrice]) : 0, qty: num(v[col.qty]), priceDate: "", source: col.source ? text(v[col.source]).trim() : "inventaire importé" });
  });
  if (!lines.length) return NextResponse.json({ error: "Aucune ligne de produit trouvée." }, { status: 400 });
  const inv: Inventory = { date: new Date(`${date}T12:00:00Z`).toISOString(), suppliers: [...new Set(lines.map((l) => l.supplier).filter(Boolean))], author: user.id, lines, file: file.name } as Inventory;
  await kvSet(`inventory:${inv.date}`, inv);
  return NextResponse.json({ ok: true, inventory: inv });
}
