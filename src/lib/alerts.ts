// Alertes du matin : hausses de prix, contrats, caisse non clôturée, veille.
import { readInvoiceLines } from "./connectors/google";
import { getDays, getClosures, parisToday } from "./connectors/zelty";
import { kvGet, kvSet } from "./store";
import { listSubs, notify } from "./push";
import { runVeille } from "./veille";
import { connected } from "./env";

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split("-").reverse().join("/");

/** Nouvelles lignes de factures dont le prix a monté par rapport à l'achat précédent. */
export async function priceAlerts(): Promise<string> {
  if (!connected.sheet()) return "feuille non connectée";
  const subs = (await listSubs()).filter((s) => s.prefs?.prix);
  if (!subs.length) return "personne d'abonné";
  const minThreshold = Math.min(...subs.map((s) => s.threshold || 5));
  const seen = await kvGet<string>("alerts:prices:seen", shift(parisToday(), -7));
  const lines = (await readInvoiceLines()).sort((a, b) => a.date.localeCompare(b.date));
  const last = new Map<string, number>();
  const hikes: Array<{ text: string; pct: number }> = [];
  const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  let maxDate = seen;
  for (const l of lines) {
    const k = `${l.supplier}|${l.product}`;
    const prev = last.get(k);
    if (l.date > seen && prev && l.unitPrice > prev) {
      const pct = ((l.unitPrice - prev) / prev) * 100;
      if (pct >= minThreshold) hikes.push({ text: `${l.product} (${l.supplier}) : ${eur(prev)} → ${eur(l.unitPrice)} HT${l.unit ? `/${l.unit}` : ""} (+${Math.round(pct)} %)`, pct });
    }
    last.set(k, l.unitPrice);
    if (l.date > maxDate) maxDate = l.date;
  }
  await kvSet("alerts:prices:seen", maxDate);
  if (!hikes.length) return "aucune hausse";
  hikes.sort((a, b) => b.pct - a.pct);
  let sent = 0;
  for (const s of subs) {
    const mine = hikes.filter((h) => h.pct >= (s.threshold || 5));
    if (!mine.length) continue;
    sent += await notify("prix", `${mine.length} hausse${mine.length > 1 ? "s" : ""} de prix`, mine.slice(0, 3).map((h) => h.text).join("\n") + (mine.length > 3 ? `\n+${mine.length - 3} autres dans Achats` : ""), "/achats", (x) => x.endpoint === s.endpoint);
  }
  return `${hikes.length} hausses, ${sent} envois`;
}

/** Contrats dont la date limite de résiliation (fin − préavis) arrive dans les 30 jours. */
export async function contractAlerts(): Promise<string> {
  const list = await kvGet<Array<{ id: string; name: string; end: string; notice: string; status: string }>>("contracts", []);
  const today = parisToday();
  const out: string[] = [];
  for (const c of list) {
    if (!c.end || /résili/i.test(c.status ?? "") && c.status !== "à résilier") continue;
    c.notice = c.notice ?? "";
    const months = Number((c.notice.match(/(\d+)\s*mois/) ?? [])[1] ?? 0);
    const days = Number((c.notice.match(/(\d+)\s*jours?/) ?? [])[1] ?? 0);
    const d = new Date(c.end + "T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - months);
    d.setUTCDate(d.getUTCDate() - days);
    const limit = d.toISOString().slice(0, 10);
    const inDays = Math.round((Date.parse(limit) - Date.parse(today)) / 86400000);
    const key = `alerts:contract:${c.id}:${c.end}`;
    if (inDays <= 30 && inDays >= -3 && !(await kvGet<boolean>(key, false))) {
      await notify("contrats", `Contrat : ${c.name}`, `À résilier avant le ${fr(limit)} (fin le ${fr(c.end)}${c.notice ? `, préavis ${c.notice}` : ""}).`, "/contrats");
      await kvSet(key, true);
      out.push(c.name);
    }
  }
  return out.length ? out.join(", ") : "rien à signaler";
}

/** Hier il y a eu des ventes mais pas de clôture Z. */
export async function closureAlert(): Promise<string> {
  if (!connected.zelty()) return "Zelty non connecté";
  const y = shift(parisToday(), -1);
  const [{ s }] = await getDays(y, y);
  if (!s.orders) return "fermé hier";
  const z = await getClosures(y, y);
  if (z[y]) return "clôturée";
  await notify("caisse", "Caisse non clôturée", `La journée du ${fr(y)} n'a pas de clôture Z dans Zelty (${Math.round(s.ca).toLocaleString("fr-FR")} € de ventes).`, "/");
  return "alerte envoyée";
}

/** Veille du matin, puis notification avec l'essentiel. */
export async function veilleAlert(): Promise<string> {
  if (!connected.claude()) return "clé Claude absente";
  const subs = (await listSubs()).filter((s) => s.prefs?.veille);
  if (!subs.length) return "personne d'abonné";
  const d = await runVeille();
  await notify("veille", `Veille du jour · ${d.items.length} actualité${d.items.length > 1 ? "s" : ""}`, d.essentiel.slice(0, 180), "/veille");
  return `${d.items.length} actualités`;
}
