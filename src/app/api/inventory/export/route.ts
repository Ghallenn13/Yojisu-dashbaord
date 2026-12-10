import ExcelJS from "exceljs";
import { getUser } from "@/lib/session";

// Génère le fichier Excel de l'inventaire affiché.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return new Response("Non connecté", { status: 401 });
  const { lines } = (await req.json()) as { lines: Array<{ product: string; supplier: string; unit: string; unitPrice: number; qty: number; source: string }> };

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Inventaire");
  ws.columns = [
    { header: "Produit", key: "product", width: 32 },
    { header: "Fournisseur", key: "supplier", width: 18 },
    { header: "Unité", key: "unit", width: 12 },
    { header: "Prix unitaire HT", key: "unitPrice", width: 16, style: { numFmt: "#,##0.00 €" } },
    { header: "Quantité", key: "qty", width: 12 },
    { header: "Valeur HT", key: "value", width: 14, style: { numFmt: "#,##0.00 €" } },
    { header: "Source du prix", key: "source", width: 24 },
  ];
  ws.getRow(1).font = { bold: true };
  lines.forEach((l, i) => {
    const r = i + 2;
    ws.addRow({ ...l });
    ws.getCell(`F${r}`).value = { formula: `D${r}*E${r}` };
  });
  const last = lines.length + 1;
  const total = ws.addRow({ product: "Total" });
  total.font = { bold: true };
  ws.getCell(`F${last + 1}`).value = { formula: `SUM(F2:F${last})` };

  const buf = await wb.xlsx.writeBuffer();
  const name = `Inventaire_${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}
