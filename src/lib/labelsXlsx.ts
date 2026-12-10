// Fichier Excel des étiquettes : portage fidèle de etiquettes.py sur le modèle de Raphaël.
// 6 étiquettes par bande de 7 lignes × 7 colonnes, logo du modèle sur chacune.
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { LABELS_LOGO_PNG_B64, LABELS_TEMPLATE_B64 } from "./assets-labels-template";
import type { Label } from "./labels";

const colName = (n: number) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const fmt = (x: number) => { const s = (Math.round(x * 100) / 100).toFixed(2).replace(".", ","); return s.endsWith(",00") ? s.slice(0, -3) : s; };
const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o ?? {}));

export async function buildLabelsXlsx(labels: Label[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(LABELS_TEMPLATE_B64, "base64") as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  wb.worksheets.slice(1).forEach((s) => wb.removeWorksheet(s.id));

  // Styles d'une étiquette (lignes 1-7, colonnes 1-7) et position du logo.
  const tpl: Record<string, Partial<ExcelJS.Style>> = {};
  for (let r = 1; r <= 7; r++) for (let c = 1; c <= 7; c++) tpl[`${r},${c}`] = clone(ws.getCell(r, c).style);
  // Logo : même position que dans le modèle (colonne B, ligne 2, décalage 12700 × 25399 EMU, 201551 × 342899 EMU).
  const logoId = wb.addImage({ base64: LABELS_LOGO_PNG_B64, extension: "png" });
  const anchor = { nativeColOff: 12700, nativeRowOff: 25399 };
  const ext = { width: 201551 / 9525, height: 342899 / 9525 };
  const fonts = { C2: clone(ws.getCell("C2").font), E2: clone(ws.getCell("E2").font), C3: clone(ws.getCell("C3").font), E2align: clone(ws.getCell("E2").alignment) };

  // On repart d'une feuille vide (même styles de classeur, même logo).
  const merges = Object.keys((ws as unknown as { _merges: Record<string, unknown> })._merges ?? {});
  merges.forEach((m) => ws.unMergeCells(m));
  const maxr = ws.rowCount;
  for (let r = 1; r <= maxr; r++) for (let c = 1; c <= 42; c++) ws.getCell(r, c).value = null;
  const nb = Math.max(1, Math.ceil(labels.length / 6));
  if (maxr > nb * 7 + 1) ws.spliceRows(nb * 7 + 2, maxr - (nb * 7 + 1));

  const paint = (R: number, C: number) => {
    for (let r = 1; r <= 7; r++) for (let c = 1; c <= 7; c++) ws.getCell(R + r, C + c).style = clone(tpl[`${r},${c}`]);
  };
  const at = (R: number, C: number, a: string) => ws.getCell(R + Number(a[1]), C + a.charCodeAt(0) - 64);
  const merge = (R: number, C: number, a: string, z: string) =>
    ws.mergeCells(R + Number(a[1]), C + a.charCodeAt(0) - 64, R + Number(z[1]), C + z.charCodeAt(0) - 64);

  labels.forEach((p, i) => {
    const R = Math.floor(i / 6) * 7, C = (i % 6) * 7;
    const alc = p.type === "alcool";
    paint(R, C);
    const ms: Array<[string, string]> = [["B5", "D5"], ["C4", "D4"], ["C2", "D2"], ["E2", "F2"], ...(alc ? [["C3", "D3"], ["E3", "F3"]] as Array<[string, string]> : [["C3", "E3"]] as Array<[string, string]>)];
    ms.forEach(([a, z]) => merge(R, C, a, z));

    const c2 = at(R, C, "C2");
    c2.value = p.nom;
    if (p.nom.length > 13) c2.font = { ...fonts.C2, size: 10 };
    const e2 = at(R, C, "E2");
    e2.value = p.prix;
    e2.numFmt = '#,##0.00\\ "€"';
    at(R, C, "C3").value = p.sous1 || null;
    if (alc) {
      const e3 = at(R, C, "E3");
      e3.value = p.sous2 || null;
      e3.font = { ...fonts.E2, bold: false, size: 11 };
      e3.alignment = clone(fonts.E2align);
      at(R, C, "C3").font = { ...fonts.C3, size: 11 };
    } else {
      at(R, C, "C4").value = p.sous2 || null;
      at(R, C, "B5").value = p.marque || null;
    }
    at(R, C, "E5").value = p.contenance ? `${fmt(p.prix / p.contenance)}€/${p.unite}` : null;

    ws.addImage(logoId, {
      tl: { nativeCol: C + 1, nativeColOff: anchor.nativeColOff, nativeRow: R + 1, nativeRowOff: anchor.nativeRowOff } as unknown as ExcelJS.Anchor,
      ext,
      editAs: "oneCell",
    });
  });
  for (let i = labels.length; i < nb * 6; i++) paint(Math.floor(i / 6) * 7, (i % 6) * 7);

  const W = [1, 2.625, 5.5, 10, 5, 2.875, 1.875];
  for (let k = 0; k < 42; k++) ws.getColumn(k + 1).width = W[k % 7];
  for (let b = 0; b < nb; b++) for (const k of [1, 6]) ws.getRow(b * 7 + k).height = 10.05;
  ws.pageSetup.printArea = `A1:${colName(41)}${nb * 7}`;

  // ExcelJS remet la police par défaut en Calibri 11 ; le modèle est en Calibri 12, ce qui change la largeur
  // des colonnes. On remet la police du modèle pour que les étiquettes gardent exactement leur taille.
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const styles = await zip.file("xl/styles.xml")!.async("string");
  const count = Number(/<fonts count="(\d+)"/.exec(styles)?.[1] ?? 0);
  const normal = '<font><sz val="12"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>';
  zip.file("xl/styles.xml", styles
    .replace(/<fonts count="\d+"/, `<fonts count="${count + 1}"`)
    .replace("</fonts>", `${normal}</fonts>`)
    .replace(/(<cellStyleXfs[^>]*>\s*<xf[^>]*?)fontId="\d+"/, `$1fontId="${count}"`));
  zip.file("xl/worksheets/sheet1.xml", (await zip.file("xl/worksheets/sheet1.xml")!.async("string")).replace("<sheetFormatPr ", '<sheetFormatPr baseColWidth="10" '));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
