// Duplicata de ticket en PDF, au format ticket de caisse (80 mm), en texte (pas une image) : léger et lisible partout.
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Ticket } from "./connectors/zelty";
import type { Company } from "./company";
import type { PrintOptions } from "./ticketPrint";

const MM = 72 / 25.4;
const W = 80 * MM, MARGIN = 4 * MM, INNER = W - 2 * MARGIN;
const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, " "); // montants en chiffres, « EUR » sur les totaux (le signe € manque dans certaines visionneuses)
const MODE: Record<string, string> = { eat_in: "Sur place", takeaway: "À emporter", delivery: "Livraison" };

type Op = { kind: "text"; text: string; size: number; bold?: boolean; align?: "left" | "center" | "right"; gray?: boolean }
  | { kind: "row"; left: string; right: string; size: number; bold?: boolean; gray?: boolean; indent?: number }
  | { kind: "rule"; dashed?: boolean } | { kind: "box"; text: string } | { kind: "space"; h: number }
  | { kind: "cols"; cells: string[]; size: number; bold?: boolean };

export function ticketFileName(t: Ticket, detailed: boolean): string {
  const d = new Date(t.createdAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }).replace(/\//g, "-");
  return `Ticket ${t.ref} du ${d}${detailed ? "" : " sans détail"}.pdf`;
}

export async function ticketPdf(t: Ticket, c: Company, o: PrintOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Courier), bold = await doc.embedFont(StandardFonts.CourierBold);
  // Les polices standard ne connaissent pas tous les caractères (japonais…) : on les remplace.
  const safe = (f: PDFFont, s: string) => [...s.replace(/[  ]/g, " ")].map((ch) => { try { f.encodeText(ch); return ch; } catch { return "?"; } }).join("");
  const wrap = (f: PDFFont, s: string, size: number, width: number): string[] => {
    const words = safe(f, s).split(" "), out: string[] = [];
    let line = "";
    for (const w of words) { const n = line ? `${line} ${w}` : w; if (f.widthOfTextAtSize(n, size) <= width || !line) line = n; else { out.push(line); line = w; } }
    if (line) out.push(line);
    return out;
  };

  const d = new Date(t.createdAt);
  const date = d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  const ops: Op[] = [];
  ops.push({ kind: "text", text: c.name, size: 15, bold: true, align: "center" });
  for (const l of [c.legal, c.address, c.phone && `Tél. ${c.phone}`, c.siret && `SIRET ${c.siret}`, c.tva && `TVA ${c.tva}`].filter(Boolean) as string[]) ops.push({ kind: "text", text: l, size: 8, align: "center", gray: true });
  ops.push({ kind: "space", h: 6 }, { kind: "box", text: "DUPLICATA" }, { kind: "space", h: 6 });
  ops.push({ kind: "row", left: `Ticket n° ${t.ref}`, right: `${date} ${time}`, size: 8.5 });
  ops.push({ kind: "row", left: MODE[t.mode] ?? "", right: t.seats > 0 && o.detailed ? `${t.seats} couvert${t.seats > 1 ? "s" : ""}` : "", size: 8.5 });
  if (o.customer) ops.push({ kind: "text", text: `Client : ${o.customer}`, size: 8.5 });
  ops.push({ kind: "rule", dashed: true });
  if (o.detailed) {
    for (const l of t.lines) {
      ops.push({ kind: "row", left: `${l.qty} x ${l.name}${l.qty > 1 ? ` (${eur(l.unit)})` : ""}`, right: eur(l.total), size: 8.5 });
      for (const x of l.options) ops.push({ kind: "row", left: `+ ${x}`, right: "", size: 8, gray: true, indent: 10 });
    }
    if (t.discount > 0) ops.push({ kind: "row", left: "Remise", right: `- ${eur(t.discount)}`, size: 8.5 });
  } else {
    ops.push({ kind: "row", left: `${o.label || "Prestation de restauration"}${t.seats > 0 ? ` (${t.seats} couvert${t.seats > 1 ? "s" : ""})` : ""}`, right: eur(t.ttc), size: 8.5 });
  }
  ops.push({ kind: "rule", dashed: true });
  ops.push({ kind: "row", left: "TOTAL TTC", right: `${eur(t.ttc)} EUR`, size: 11, bold: true });
  ops.push({ kind: "row", left: "Total HT", right: `${eur(t.ht)} EUR`, size: 8.5, gray: true });
  ops.push({ kind: "rule", dashed: true });
  ops.push({ kind: "cols", cells: ["TVA", "HT", "TVA", "TTC"], size: 7.5, bold: true });
  for (const x of t.taxes.filter((x) => x.ttc !== 0)) ops.push({ kind: "cols", cells: [`${String(x.rate).replace(".", ",")} %`, eur(x.base), eur(x.tva), eur(x.ttc)], size: 7.5 });
  ops.push({ kind: "rule", dashed: true });
  for (const p of t.payments) ops.push({ kind: "row", left: p.method, right: eur(p.amount), size: 8.5 });
  ops.push({ kind: "rule", dashed: true });
  if (c.footer) ops.push({ kind: "text", text: c.footer, size: 8.5, align: "center" });
  ops.push({ kind: "space", h: 4 });
  ops.push({ kind: "text", text: `Duplicata édité le ${new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}`, size: 7, align: "center", gray: true });
  ops.push({ kind: "text", text: "Original enregistré en caisse (Zelty)", size: 7, align: "center", gray: true });

  // 1er passage : hauteur ; 2e : dessin.
  const lineH = (size: number) => size * 1.35;
  const layout = (draw: ((y: number) => void) | null) => {
    let y = 0;
    const steps: Array<(top: number) => void> = [];
    for (const op of ops) {
      if (op.kind === "space") { y += op.h; continue; }
      if (op.kind === "rule") { const yy = y + 4; steps.push((top) => page!.drawLine({ start: { x: MARGIN, y: top - yy }, end: { x: W - MARGIN, y: top - yy }, thickness: 0.6, color: rgb(0.1, 0.1, 0.1), dashArray: op.dashed ? [2, 2] : undefined })); y += 9; continue; }
      if (op.kind === "box") { const yy = y; steps.push((top) => { page!.drawRectangle({ x: MARGIN, y: top - yy - 16, width: INNER, height: 16, borderWidth: 1, borderColor: rgb(0.1, 0.1, 0.1) }); const tw = bold.widthOfTextAtSize(op.text, 10); page!.drawText(op.text, { x: (W - tw) / 2, y: top - yy - 11.5, size: 10, font: bold }); }); y += 16; continue; }
      if (op.kind === "text") {
        const f = op.bold ? bold : reg;
        for (const l of wrap(f, op.text, op.size, INNER)) {
          const yy = y, tw = f.widthOfTextAtSize(l, op.size);
          const x = op.align === "center" ? (W - tw) / 2 : op.align === "right" ? W - MARGIN - tw : MARGIN;
          steps.push((top) => page!.drawText(l, { x, y: top - yy - op.size, size: op.size, font: f, color: op.gray ? rgb(0.3, 0.3, 0.3) : rgb(0.05, 0.05, 0.05) }));
          y += lineH(op.size);
        }
        continue;
      }
      if (op.kind === "row") {
        const f = op.bold ? bold : reg, right = safe(f, op.right), rw = f.widthOfTextAtSize(right, op.size), ind = op.indent ?? 0;
        const lines = wrap(f, op.left, op.size, INNER - ind - rw - 6);
        lines.forEach((l, i) => {
          const yy = y;
          steps.push((top) => {
            const color = op.gray ? rgb(0.3, 0.3, 0.3) : rgb(0.05, 0.05, 0.05);
            page!.drawText(l, { x: MARGIN + ind, y: top - yy - op.size, size: op.size, font: f, color });
            if (i === 0 && right) page!.drawText(right, { x: W - MARGIN - rw, y: top - yy - op.size, size: op.size, font: f, color });
          });
          y += lineH(op.size);
        });
        continue;
      }
      if (op.kind === "cols") {
        const f = op.bold ? bold : reg, yy = y, colW = INNER / 4;
        op.cells.forEach((cell, i) => {
          const s = safe(f, cell), tw = f.widthOfTextAtSize(s, op.size);
          const x = i === 0 ? MARGIN : MARGIN + colW * (i + 1) - tw;
          steps.push((top) => page!.drawText(s, { x, y: top - yy - op.size, size: op.size, font: f }));
        });
        y += lineH(op.size);
      }
    }
    if (draw) steps.forEach((s) => s(0));
    return { height: y, steps };
  };
  let page: ReturnType<typeof doc.addPage> | null = null;
  const { height, steps } = layout(null);
  const H = height + 2 * MARGIN + 6;
  page = doc.addPage([W, H]);
  for (const s of steps) s(H - MARGIN);
  doc.setTitle(`Duplicata ticket ${t.ref} du ${date}`);
  doc.setAuthor(c.name);
  doc.setCreator("Yojis'u Hub");
  return doc.save();
}
