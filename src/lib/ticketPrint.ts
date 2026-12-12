// Mise en page d'un duplicata de ticket (format ticket de caisse 80 mm, imprimable ou enregistrable en PDF).
import type { Ticket } from "./connectors/zelty";
import type { Company } from "./company";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const MODE: Record<string, string> = { eat_in: "Sur place", takeaway: "À emporter", delivery: "Livraison" };

export type PrintOptions = { detailed: boolean; label: string; customer: string };

export function ticketHtml(t: Ticket, c: Company, o: PrintOptions): string {
  const d = new Date(t.createdAt);
  const date = d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  const row = (l: string, r: string, cls = "") => `<div class="row ${cls}"><span>${l}</span><span>${r}</span></div>`;
  const lines = o.detailed
    ? t.lines.map((l) => row(`${l.qty} × ${esc(l.name)}${l.qty > 1 ? ` <small>(${eur(l.unit)})</small>` : ""}`, eur(l.total)) + l.options.map((x) => `<div class="opt">+ ${esc(x)}</div>`).join("")).join("") +
      (t.discount > 0 ? row("Remise", "− " + eur(t.discount)) : "")
    : row(esc(o.label || "Prestation de restauration") + (t.seats > 0 ? ` <small>(${t.seats} couvert${t.seats > 1 ? "s" : ""})</small>` : ""), eur(t.ttc));
  const taxes = t.taxes.filter((x) => x.ttc !== 0);
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Ticket ${esc(t.ref)} du ${date}</title>
<style>
@page { size: 80mm auto; margin: 4mm; }
* { box-sizing: border-box; }
body { font: 12px/1.45 "Courier New", ui-monospace, monospace; color: #111; margin: 0 auto; width: 72mm; padding: 6mm 0; }
h1 { font-size: 18px; margin: 0; text-align: center; letter-spacing: .5px; }
.c { text-align: center; } .muted { color: #444; } small { color: #444; }
.dup { text-align: center; font-weight: bold; border: 1.5px solid #111; padding: 2px; margin: 8px 0; letter-spacing: 2px; }
hr { border: 0; border-top: 1px dashed #111; margin: 8px 0; }
.row { display: flex; justify-content: space-between; gap: 8px; } .row span:last-child { white-space: nowrap; }
.opt { padding-left: 14px; color: #444; }
.big { font-size: 15px; font-weight: bold; }
table { width: 100%; border-collapse: collapse; font-size: 11px; } th, td { text-align: right; padding: 1px 0; } th:first-child, td:first-child { text-align: left; }
.bar { position: fixed; top: 8px; right: 8px; display: flex; gap: 6px; font-family: system-ui, sans-serif; }
.bar button { padding: 8px 12px; border-radius: 8px; border: 1px solid #999; background: #fff; font-size: 13px; cursor: pointer; }
@media print { .bar { display: none; } body { padding: 0; } }
@media screen { html { background: #eee; } body { background: #fff; padding: 6mm 4mm; margin-top: 16px; box-shadow: 0 2px 10px rgba(0,0,0,.15); } }
</style></head><body>
<div class="bar"><button onclick="window.print()">Imprimer / PDF</button></div>
<h1>${esc(c.name)}</h1>
<div class="c muted">${[c.legal, c.address, c.phone && "Tél. " + c.phone, c.siret && "SIRET " + c.siret, c.tva && "TVA " + c.tva].filter(Boolean).map((x) => esc(String(x))).join("<br>")}</div>
<div class="dup">DUPLICATA</div>
${row(`Ticket n° ${esc(t.ref)}`, `${date} ${time}`)}
${row(MODE[t.mode] ?? "", t.seats > 0 && o.detailed ? `${t.seats} couvert${t.seats > 1 ? "s" : ""}` : "")}
${o.customer ? `<div>Client : ${esc(o.customer)}</div>` : ""}
<hr>
${lines}
<hr>
${row("TOTAL TTC", eur(t.ttc), "big")}
${row("Total HT", eur(t.ht), "muted")}
<hr>
<table><thead><tr><th>TVA</th><th>HT</th><th>TVA</th><th>TTC</th></tr></thead><tbody>
${taxes.map((x) => `<tr><td>${String(x.rate).replace(".", ",")} %</td><td>${eur(x.base)}</td><td>${eur(x.tva)}</td><td>${eur(x.ttc)}</td></tr>`).join("")}
</tbody></table>
<hr>
${t.payments.map((p) => row(esc(p.method), eur(p.amount))).join("")}
<hr>
<div class="c">${esc(c.footer)}</div>
<div class="c muted" style="margin-top:6px;font-size:10px">Duplicata édité le ${new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}<br>Original enregistré en caisse (Zelty)</div>
</body></html>`;
}
