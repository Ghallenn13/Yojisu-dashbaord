// Export comptable mensuel (Excel) : ventes, CA, TVA par taux, modes de règlement, sans le détail des tickets.
import ExcelJS from "exceljs";
import { getDays, sumDays, getClosures, getCategories, getPaymentMethods, methodName, categoryOfItem, CATEGORY_LABEL, parisToday, type Category } from "./connectors/zelty";

const EUR = '#,##0.00 "€"';
const MODE_LABEL: Record<string, string> = { eat_in: "Sur place", takeaway: "À emporter", delivery: "Livraison" };
const frDate = (iso: string) => iso.split("-").reverse().join("/");
const rateLabel = (r: string) => `${String(r).replace(".", ",")} %`;

export function monthRange(month: string): { from: string; to: string; label: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const end = `${month}-${String(last).padStart(2, "0")}`;
  const today = parisToday();
  const to = end < today ? end : today; // mois en cours : jusqu'à aujourd'hui
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
  return { from, to, label };
}

export async function buildAccountingXlsx(month: string): Promise<{ buffer: Buffer; filename: string }> {
  const { from, to, label } = monthRange(month);
  const rawDays = await getDays(from, to);
  const names = await getPaymentMethods().catch(() => ({} as Record<string, string>));
  // Moyens de paiement regroupés sous leur nom
  const rename = (p: Record<string, number>) => { const o: Record<string, number> = {}; for (const [k, v] of Object.entries(p ?? {})) { const n = methodName(k, names); o[n] = (o[n] ?? 0) + v; } return o; };
  const days = rawDays.map((d) => ({ ...d, s: { ...d.s, payments: rename(d.s.payments) } }));
  const total = sumDays(days);
  const [closures, cats] = await Promise.all([getClosures(from, to).catch(() => ({} as Record<string, { ttc: number; tva: number }>)), getCategories().catch(() => ({} as Record<string, Category>))]);

  const rates = [...new Set(days.flatMap((d) => Object.keys(d.s.taxes ?? {})))].filter((r) => Math.abs(total.taxes[r]?.[0] ?? 0) >= 0.01).sort((a, b) => Number(a) - Number(b));
  const methods = Object.entries(total.payments).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const tva = Object.values(total.taxes).reduce((s, [, t]) => s + t, 0);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Yojis'u Hub";
  const head = (ws: ExcelJS.Worksheet, row: number) => { const r = ws.getRow(row); r.font = { bold: true, color: { argb: "FFFFFFFF" } }; r.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B2A25" } }; }); };

  // ---------- Synthèse ----------
  const s = wb.addWorksheet("Synthèse", { views: [{ showGridLines: false }] });
  s.columns = [{ width: 34 }, { width: 18 }, { width: 18 }, { width: 18 }];
  s.addRow([`Yojis'u — Export comptable — ${label}`]).font = { bold: true, size: 14 };
  const partial = to === parisToday();
  s.addRow([`Période du ${frDate(from)} au ${frDate(to)}${partial ? " (mois en cours : la journée du jour n'est pas encore clôturée)" : ""}`]);
  s.addRow([`Source : caisse Zelty · généré le ${new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}`]).font = { italic: true, color: { argb: "FF777777" } };
  s.addRow([]);

  const section = (title: string) => { s.addRow([]); const r = s.addRow([title]); r.font = { bold: true, size: 12 }; };
  section("Chiffres du mois");
  const kv = (k: string, v: number, money = true) => { const r = s.addRow([k, v]); if (money) r.getCell(2).numFmt = EUR; };
  kv("Nombre de ventes (tickets)", total.orders, false);
  kv("Couverts", total.covers, false);
  kv("CA TTC", total.ca);
  kv("CA HT", total.caHT);
  kv("TVA collectée", tva);
  kv("Ticket moyen TTC", total.orders ? total.ca / total.orders : 0);

  section("TVA par taux");
  head(s, s.addRow(["Taux", "Base HT", "TVA", "TTC"]).number);
  for (const r of rates) { const [b, t] = total.taxes[r]; const row = s.addRow([rateLabel(r), b, t, b + t]); [2, 3, 4].forEach((c) => (row.getCell(c).numFmt = EUR)); }
  { const b = rates.reduce((a, r) => a + total.taxes[r][0], 0); const row = s.addRow(["Total", b, tva, b + tva]); row.font = { bold: true }; [2, 3, 4].forEach((c) => (row.getCell(c).numFmt = EUR)); }

  section("Modes de règlement");
  head(s, s.addRow(["Mode", "Montant", "Part"]).number);
  const paid = methods.reduce((a, m) => a + total.payments[m], 0);
  for (const m of methods) { const row = s.addRow([m, total.payments[m], paid ? total.payments[m] / paid : 0]); row.getCell(2).numFmt = EUR; row.getCell(3).numFmt = "0.0%"; }
  { const row = s.addRow(["Total encaissé", paid]); row.font = { bold: true }; row.getCell(2).numFmt = EUR; }
  if (Math.abs(paid - total.ca) >= 1) { const row = s.addRow(["Écart encaissé / CA TTC", paid - total.ca]); row.getCell(2).numFmt = EUR; row.font = { italic: true }; }

  section("Ventes par mode");
  head(s, s.addRow(["Mode", "Tickets", "CA TTC", "Couverts"]).number);
  for (const [m, [n, ca, cov]] of Object.entries(total.modes).sort((a, b) => b[1][1] - a[1][1])) { const row = s.addRow([MODE_LABEL[m] ?? m, n, ca, cov]); row.getCell(3).numFmt = EUR; }

  section("CA par catégorie");
  head(s, s.addRow(["Catégorie", "CA TTC"]).number);
  const byCat: Partial<Record<Category, number>> = {};
  for (const [name, [, t]] of Object.entries(total.items)) { const c = categoryOfItem(name, cats); byCat[c] = (byCat[c] ?? 0) + t; }
  for (const [c, v] of (Object.entries(byCat) as Array<[Category, number]>).sort((a, b) => b[1] - a[1])) { const row = s.addRow([CATEGORY_LABEL[c], v]); row.getCell(2).numFmt = EUR; }

  section("Contrôle avec les clôtures de caisse (Z)");
  const zTtc = Object.values(closures).reduce((a, z) => a + z.ttc, 0), zTva = Object.values(closures).reduce((a, z) => a + z.tva, 0);
  const closedDays = days.filter((d) => closures[d.day]).length, workedDays = days.filter((d) => d.s.orders > 0).length;
  head(s, s.addRow(["", "Clôtures Z", "Calcul tickets", "Écart"]).number);
  { const row = s.addRow(["CA TTC", zTtc, total.ca, total.ca - zTtc]); [2, 3, 4].forEach((c) => (row.getCell(c).numFmt = EUR)); }
  { const row = s.addRow(["TVA", zTva, tva, tva - zTva]); [2, 3, 4].forEach((c) => (row.getCell(c).numFmt = EUR)); }
  s.addRow([`Jours clôturés : ${closedDays} sur ${workedDays} jours travaillés`]).font = { italic: true, color: { argb: "FF777777" } };

  // ---------- Par jour ----------
  const j = wb.addWorksheet("Par jour", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  const cols = ["Date", "Tickets", "Couverts", "CA TTC", "CA HT", ...rates.map((r) => `TVA ${rateLabel(r)}`), "TVA totale", ...methods, "Z TTC", "Écart Z"];
  j.columns = cols.map((c, i) => ({ header: c, width: i === 0 ? 12 : Math.max(12, c.length + 2) }));
  head(j, 1);
  for (const { day, s: d } of days) {
    if (!d.orders && !closures[day]) continue;
    const t = Object.values(d.taxes ?? {}).reduce((a, [, v]) => a + v, 0);
    j.addRow([frDate(day), d.orders, d.covers, d.ca, d.caHT, ...rates.map((r) => d.taxes?.[r]?.[1] ?? 0), t, ...methods.map((m) => d.payments?.[m] ?? 0), closures[day]?.ttc ?? null, closures[day] ? d.ca - closures[day].ttc : null]);
  }
  const last = j.rowCount;
  const tot = j.addRow(["Total", ...cols.slice(1).map((_, i) => ({ formula: `SUM(${j.getColumn(i + 2).letter}2:${j.getColumn(i + 2).letter}${last})` }))]);
  tot.font = { bold: true };
  for (let c = 4; c <= cols.length; c++) j.getColumn(c).numFmt = EUR;

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, filename: `Export comptable Yojisu ${month}.xlsx` };
}
