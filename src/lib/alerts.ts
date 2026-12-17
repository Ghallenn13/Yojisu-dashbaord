// Alertes du matin : hausses de prix, contrats, caisse non clôturée, bilan du lundi.
import { readInvoiceLines } from "./connectors/google";
import { getDays, getClosures, parisToday } from "./connectors/zelty";
import { kvGet, kvSet } from "./store";
import { listSubs, notify } from "./push";
import { forecastAccuracy } from "./forecast";
import { incidentLabel, incidentsWithImpact } from "./incidents";
import { connected } from "./env";

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split("-").reverse().join("/");

/** Nouvelles lignes de factures dont le prix a monté par rapport à l'achat précédent. */
export async function priceAlerts(): Promise<string> {
  if (!connected.sheet()) return "feuille non connectée";
  const subs = (await listSubs()).filter((s) => s.prefs?.prix !== false);
  const minThreshold = subs.length ? Math.min(...subs.map((s) => s.threshold || 5)) : 5;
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
  const { addNotif } = await import("./push");
  await addNotif("prix", `${hikes.length} hausse${hikes.length > 1 ? "s" : ""} de prix`, hikes.map((h) => h.text).join("\n"), "/achats").catch(() => {});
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
      await notify("contrats", `Contrat : ${c.name}`, `À résilier avant le ${fr(limit)} (fin le ${fr(c.end)}${c.notice ? `, préavis ${c.notice}` : ""}).`, "/agenda");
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

/** Lundi matin : bilan de la semaine écoulée (lundi → dimanche) face à la même semaine N-1. */
export async function weeklyAlert(force = false): Promise<string> {
  if (!connected.zelty()) return "Zelty non connecté";
  const today = parisToday();
  const dow = new Date(today + "T12:00:00Z").getUTCDay(); // 1 = lundi
  if (dow !== 1 && !force) return "pas lundi";

  const from = shift(today, -7), to = shift(today, -1);
  const [cur, ly, prev4] = await Promise.all([getDays(from, to), getDays(shift(from, -364), shift(to, -364)), getDays(shift(from, -28), shift(from, -1))]);
  const sum = (l: typeof cur) => l.reduce((a, d) => a + d.s.ca, 0);
  const ca = sum(cur), caLy = sum(ly);
  if (!ca) return "semaine fermée";
  const eur = (n: number) => Math.round(n).toLocaleString("fr-FR") + " €";
  const dayName = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", timeZone: "UTC" });
  const open = cur.filter((d) => d.s.orders > 0).sort((a, b) => b.s.ca - a.s.ca);
  const best = open[0], worst = open[open.length - 1];
  // Plats : quantités de la semaine contre la moyenne des 4 semaines d'avant (au moins 10 ventes).
  const qty = (l: typeof cur) => { const m = new Map<string, number>(); for (const d of l) for (const [k, [q]] of Object.entries(d.s.items)) m.set(k, (m.get(k) ?? 0) + q); return m; };
  const qNow = qty(cur), qBefore = qty(prev4);
  const moves = [...qNow.entries()].map(([k, q]) => ({ k, q, base: (qBefore.get(k) ?? 0) / 4 })).filter((x) => x.base >= 10 || x.q >= 10).map((x) => ({ ...x, pct: x.base ? (x.q - x.base) / x.base : 1 }));
  const up = moves.filter((x) => x.pct >= 0.25).sort((a, b) => b.pct - a.pct).slice(0, 2);
  const down = moves.filter((x) => x.pct <= -0.25).sort((a, b) => a.pct - b.pct).slice(0, 2);
  const acc = (await forecastAccuracy(7).catch(() => [])).filter((r) => r.actual > 0);
  const err = acc.length ? Math.round((acc.reduce((a, r) => a + Math.abs(r.predicted - r.actual) / r.actual, 0) / acc.length) * 100) : null;
  const pct = caLy ? Math.round(((ca - caLy) / caLy) * 100) : null;
  const lines = [
    `CA ${eur(ca)}${pct !== null ? ` (${pct >= 0 ? "+" : ""}${pct} % vs N-1)` : ""}`,
    best && worst && best !== worst ? `Meilleur jour : ${dayName(best.day)} ${eur(best.s.ca)} · plus faible : ${dayName(worst.day)} ${eur(worst.s.ca)}` : "",
    up.length ? `En hausse : ${up.map((x) => `${x.k} (+${Math.round(x.pct * 100)} %)`).join(", ")}` : "",
    down.length ? `En baisse : ${down.map((x) => `${x.k} (${Math.round(x.pct * 100)} %)`).join(", ")}` : "",
    err !== null ? `Prévision des couverts : ${err} % d'écart moyen` : "",
    ...(await incidentsWithImpact()).filter((i) => i.date >= from && i.date <= to).map((i) => `Incident ${fr(i.date).slice(0, 5)} ${incidentLabel(i)}`),
  ].filter(Boolean);
  await notify("hebdo", `Bilan de la semaine du ${fr(from).slice(0, 5)} au ${fr(to).slice(0, 5)}`, lines.join("\n"), "/ventes");
  await kvSet(`weekly:${from}`, { from, to, lines });
  return lines.join(" | ");
}
