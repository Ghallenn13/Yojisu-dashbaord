// Sources de données des blocs. Côté serveur uniquement.
// Une source renvoie toujours l'un des formats ci-dessous ; si un service
// n'est pas encore connecté, elle renvoie "empty" avec la raison (jamais de faux chiffres).
import { connected } from "../env";
import { dataChecks, parisHour, getDays, sumDays, parisToday, forgetToday, getCategories, getCatalog, categoryOfItem, normalize, CATEGORY_LABEL, type Category, type DaySummary } from "../connectors/zelty";
import { getForecast } from "../connectors/weather";
import { readInvoiceLines, readInvoiceTotals } from "../connectors/google";
import { kvGet, kvSet } from "../store";
import { frShort, categoryOf } from "../notes";
import { closedChecker } from "../closures";
import { incidentsOn, incidentsWithImpact } from "../incidents";
import { monthGoal } from "../goals";
import { fichesOverview } from "../fichesData";
import { corrections, METRICS, predictDays, type DayPrediction, type Metric } from "../predict";
import { forecastWeek, forecastAccuracy, serviceOf } from "../forecast";

export type DataResult = DataBody & { warning?: string };
type DataBody =
  | {
      kind: "kpi"; value: number; unit: string; hint?: string;
      ref?: { label: string; value: number }; // même période l'an dernier (mêmes jours de la semaine)
      goal?: { label: string; value: number }; // objectif = l'an dernier sur la période complète
      projection?: number; // projection de fin de période
      pace?: number; // part de l'objectif que l'an dernier avait atteinte à la même date / heure (0–1)
    }
  | { kind: "series"; points: Array<{ label: string; value: number; compare?: number }>; unit: string; legend?: [string, string] }
  | { kind: "table"; columns: string[]; rows: Array<{ cells: string[]; tone?: "muted" | "warn" }>; note?: string }
  | { kind: "heatmap"; rows: string[]; cols: string[]; values: number[][]; unit: string }
  | { kind: "list"; items: Array<{ label: string; value?: string; tone?: "bad" | "warn" | "good" }> }
  | { kind: "empty"; reason: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const DAY = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
const shift = (isoDay: string, n: number) => { const d = new Date(isoDay + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayLabel = (isoDay: string) => { const d = new Date(isoDay + "T12:00:00Z"); return `${DAY[d.getUTCDay()]} ${d.getUTCDate()}`; };

// Modes de vente Zelty.
const MODE_KEYS: Record<string, string[]> = { surplace: ["eat_in"], emporter: ["takeaway"], livraison: ["delivery"] };
const MODE_LABEL: Record<string, string> = { eat_in: "Sur place", takeaway: "À emporter", delivery: "Livraison" };

/** Mois civil du jour affiché : du 1er au dernier jour (sans dépasser aujourd'hui). */
function monthSpan(day: string, realToday: string): [string, string] {
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${day.slice(0, 8)}${String(last).padStart(2, "0")}`;
  return [`${day.slice(0, 8)}01`, end < realToday ? end : realToday];
}


// ---------- analyse libre des ventes par article (chat) ----------
const MODE_CODES: Record<string, string[]> = { surplace: ["eat_in"], emporter: ["takeaway"], livraison: ["delivery"] };
const eur0 = (v: number) => `${Math.round(v).toLocaleString("fr-FR")} €`;
const pct = (a: number, b: number) => (b ? `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)} %` : a ? "nouveau" : "—");

type ItemRow = [string, number, number]; // nom, quantité, CA

/** Articles d'une période, filtrés : mode de vente, mots-clés, catégories Zelty (#Nom), grande catégorie. */
async function itemRows(from: string, to: string, f: { mode?: string; terms?: string[]; cat?: string }): Promise<ItemRow[]> {
  const total = sumDays(await getDays(from, to));
  const modes = f.mode ? MODE_CODES[f.mode] : null;
  const source: Record<string, [number, number]> = {};
  if (modes) { for (const m of modes) for (const [k, [q, t]] of Object.entries(total.itemsByMode?.[m] ?? {})) { const c = source[k] ?? [0, 0]; source[k] = [c[0] + q, c[1] + t]; } }
  else Object.assign(source, total.items);
  const terms = (f.terms ?? []).map((t) => t.trim()).filter(Boolean);
  const catalog = terms.some((t) => t.startsWith("#")) || f.cat ? await getCatalog() : null;
  return Object.entries(source)
    .filter(([name]) => {
      const n = normalize(name);
      if (f.cat && categoryOfItem(name, catalog!.map) !== f.cat) return false;
      if (!terms.length) return true;
      return terms.some((t) => t.startsWith("#")
        ? (catalog!.tags[n] ?? []).some((tag) => normalize(tag) === normalize(t.slice(1)))
        : n.includes(normalize(t)));
    })
    .map(([name, [q, t]]) => [name, q, t] as ItemRow);
}
const splitTerms = (v: string | null) => (v ?? "").split(/[|,]/).map((x) => x.trim()).filter(Boolean);

function kpi(s: DaySummary, f: string): DataResult {
  if (f === "covers") return { kind: "kpi", value: s.covers, unit: "" };
  if (f === "orders") return { kind: "kpi", value: s.orders, unit: "" };
  const avg = s.covers ? s.ca / s.covers : s.orders ? s.ca / s.orders : 0;
  return { kind: "kpi", value: Math.round(f === "ca" ? s.ca : avg), unit: "€", hint: f === "avg" ? (s.covers ? "par couvert" : "par commande") : undefined };
}

/** Requête libre utilisée par les blocs créés par la conversation : sales.query?from=&to=&group=day|month&item= */
async function salesQuery(params: URLSearchParams): Promise<DataResult> {
  const today = parisToday();
  const from = params.get("from") ?? shift(today, -30);
  const to = params.get("to") ?? today;
  const group = params.get("group") ?? "day";
  const item = (params.get("item") ?? "").toLowerCase();
  const days = await getDays(from, to);
  const map = new Map<string, number>();
  for (const { day, s } of days) {
    const key = group === "month" ? day.slice(0, 7) : day;
    const v = item ? Object.entries(s.items).filter(([n]) => n.toLowerCase().includes(item)).reduce((t, [, [q]]) => t + q, 0) : s.ca;
    map.set(key, (map.get(key) ?? 0) + v);
  }
  const points = [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value: Math.round(value) }));
  return { kind: "series", points, unit: item ? "ventes" : "€" };
}

/** Calcule une source ; si une journée utilisée n'est pas sûre (écart avec le Z, pas encore clôturée…), le résultat le dit. */
export async function getSource(source: string, opts: { fresh?: boolean; days?: number; date?: string; by?: string } = {}): Promise<DataResult> {
  const checks = new Set<string>();
  const res = await dataChecks.run(checks, () => getSourceInner(source, opts));
  if (!checks.size || res.kind === "empty") return res;
  const list = [...checks];
  return { ...res, warning: `Données à vérifier : ${list.slice(0, 3).join(" ; ")}${list.length > 3 ? ` (+${list.length - 3})` : ""}` };
}

async function getSourceInner(source: string, opts: { fresh?: boolean; days?: number; date?: string; by?: string } = {}): Promise<DataResult> {
  // Jour affiché (flèches de l'accueil) : jamais dans le futur.
  const realToday = parisToday();
  const viewDay = opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date) && opts.date < realToday ? opts.date : realToday;
  if (opts.fresh) forgetToday();
  const [key, query] = source.split("?");
  try {
    if (key.startsWith("sales.")) {
      if (!connected.zelty()) return { kind: "empty", reason: "Zelty pas encore connecté" };
      if (key === "sales.query") return salesQuery(new URLSearchParams(query));
      const today = viewDay;
      // Depuis une heure donnée aujourd'hui : sales.today.since.covers?h=18 (aussi .ca, .orders)
      if (key.startsWith("sales.today.since.")) {
        const from = Math.max(0, Math.min(23, Number(new URLSearchParams(query ?? "").get("h")) || 18));
        const d = (await getDays(today, today))[0].s;
        const f = key.split(".")[3];
        const sum = (arr: number[]) => arr.slice(from).reduce((a, b) => a + b, 0);
        if (f === "covers") return { kind: "kpi", value: sum(d.hoursCovers), unit: "", hint: `depuis ${from}h` };
        if (f === "orders") return { kind: "kpi", value: sum(d.hours), unit: "", hint: `depuis ${from}h` };
        return { kind: "kpi", value: Math.round(sum(d.hoursCa)), unit: "€", hint: `depuis ${from}h` };
      }
      if (key === "sales.hours.today") {
        const d = (await getDays(today, today))[0].s;
        const items = d.hours.map((n, h) => ({ h, n })).filter((x) => x.n > 0)
          .map(({ h, n }) => ({ label: `${h}h`, value: `${n} commande${n > 1 ? "s" : ""} · ${d.hoursCovers[h]} couverts · ${Math.round(d.hoursCa[h]).toLocaleString("fr-FR")} €` }));
        return items.length ? { kind: "list", items } : { kind: "empty", reason: "Aucune commande aujourd'hui" };
      }
      if (key.startsWith("sales.today.") || key.startsWith("sales.month.")) {
        // sales.today.ca  ou  sales.today.surplace.ca / sales.today.emporter.orders / sales.month.livraison.ca …
        const parts = key.split(".");
        const field = parts.length === 4 ? parts[3] : parts[2];
        const modes = parts.length === 4 ? MODE_KEYS[parts[2]] : null;
        if (parts.length === 4 && !modes) return { kind: "empty", reason: `Mode inconnu : ${parts[2]}` };
        const pick = (d: DaySummary): DaySummary => {
          if (!modes) return d;
          const [orders, ca, covers] = modes.reduce((acc, m) => { const v = d.modes?.[m] ?? [0, 0, 0]; return [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]]; }, [0, 0, 0]);
          return { ...d, orders, ca, covers };
        };
        const val = (d: DaySummary) => { const r = kpi(pick(d), field); return r.kind === "kpi" ? r.value : 0; };
        const isMonth = parts[1] === "month";
        const [from, to] = isMonth ? monthSpan(today, realToday) : [today, today];
        const cur = pick(sumDays(await getDays(from, to)));
        const base = kpi(cur, field);
        if (base.kind !== "kpi") return base;
        // Objectif = l'an dernier, mêmes jours de la semaine (364 jours plus tôt).
        try {
          const ly = (x: string) => shift(x, -364);
          const prev = sumDays(await getDays(ly(from), ly(to)));
          const ref = { label: isMonth ? `N-1 au ${frShort(ly(to))}` : `N-1 (${dayLabel(ly(today))} ${frShort(ly(today))})`, value: val(prev) };
          if (field === "avg") return { ...base, ref };
          if (isMonth) {
            const endOfMonth = monthSpan(today, "9999-12-31")[1];
            const running = to < endOfMonth;
            const fullList = await getDays(ly(from), ly(endOfMonth));
            const fullValue = val(sumDays(fullList));
            // Jours restants du mois : seuls ceux où l'on est ouvert cette année comptent (congés, fermetures).
            const closedOn = await closedChecker();
            const rest = fullList.filter(({ day }) => shift(day, 364) > to).map(({ day, s: d }) => ({ day: shift(day, 364), value: val(d) }));
            const g = monthGoal(ref.value, rest, (d) => !!closedOn(d), base.value, running);
            const goal = { label: g.closedDays ? `Objectif = N-1 sur les jours ouverts (${g.closedDays} j fermés ; mois N-1 complet : ${fmtShort(fullValue)})` : "Objectif = mois N-1", value: g.goal };
            const { projection, pace } = g;
            return { ...base, ref, goal, projection, pace };
          }
          const goal = { label: "Objectif = même jour N-1", value: ref.value };
          if (today === realToday && field !== "avg") {
            // Journée en cours : on compare à l'an dernier à la même heure, l'objectif reste la journée entière.
            if (modes) return { ...base, goal };
            const h = parisHour();
            const arr = field === "covers" ? prev.hoursCovers : field === "orders" ? prev.hours : prev.hoursCa;
            const sameHour = Math.round((arr ?? []).slice(0, h + 1).reduce((a, b) => a + b, 0));
            return { ...base, ref: { label: `N-1 à ${h}h`, value: sameHour }, goal, pace: ref.value > 0 ? sameHour / ref.value : undefined };
          }
          return { ...base, ref, goal };
        } catch {
          return base;
        }
      }
      if (key === "sales.modes.today" || key === "sales.modes.month") {
        const d = key.endsWith("today") ? (await getDays(today, today))[0].s : sumDays(await getDays(...monthSpan(today, realToday)));
        const items = Object.entries(d.modes ?? {}).sort((a, b) => b[1][1] - a[1][1])
          .map(([m, [n, ca]]) => ({ label: `${MODE_LABEL[m] ?? m} · ${n} commande${n > 1 ? "s" : ""}`, value: `${Math.round(ca).toLocaleString("fr-FR")} €` }));
        return items.length ? { kind: "list", items } : { kind: "empty", reason: "Aucune commande" };
      }
      if (key === "sales.daily7" || key === "sales.daily30") {
        const n = key === "sales.daily7" ? 7 : 30;
        const days = await getDays(shift(today, -(n - 1)), today);
        // Même jours de la semaine l'an dernier, en comparaison.
        const prev = await getDays(shift(today, -(n - 1) - 364), shift(today, -364)).catch(() => []);
        return { kind: "series", unit: "€", legend: ["Cette année", "An dernier"], points: days.map(({ day, s: d }, i) => ({ label: dayLabel(day), value: Math.round(d.ca), compare: prev[i] ? Math.round(prev[i].s.ca) : undefined })) };
      }
      // Grille d'affluence : moyenne par jour de la semaine et par heure, sur les jours ouverts.
      if (key === "sales.heatmap") {
        const weeks = Number(new URLSearchParams(query ?? "").get("weeks")) || 8;
        const m = new URLSearchParams(query ?? "").get("m") ?? "covers";
        const days = (await getDays(shift(today, -7 * weeks), shift(today, -1))).filter(({ s: d }) => d.orders > 0);
        const hours = Array.from({ length: 13 }, (_, i) => i + 11);
        const order = [2, 3, 4, 5, 6, 0, 1];
        const names = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
        const rows: string[] = [], values: number[][] = [];
        for (const wd of order) {
          const ds = days.filter(({ day }) => new Date(day + "T12:00:00Z").getUTCDay() === wd);
          if (!ds.length) continue;
          rows.push(names[wd]);
          values.push(hours.map((h) => Math.round(ds.reduce((a, { s: d }) => a + ((m === "ca" ? d.hoursCa : m === "orders" ? d.hours : d.hoursCovers)?.[h] ?? 0), 0) / ds.length)));
        }
        return rows.length ? { kind: "heatmap", rows, cols: hours.map((h) => `${h}h`), values, unit: m === "ca" ? "€" : m === "orders" ? "commandes" : "couverts" } : { kind: "empty", reason: "Pas encore assez d'historique" };
      }
      // Sur place / à emporter, semaine par semaine (CA).
      if (key === "sales.modes.weekly") {
        const weeks = Number(new URLSearchParams(query ?? "").get("weeks")) || 12;
        const points = [];
        for (let w = weeks - 1; w >= 0; w--) {
          const to = shift(today, -7 * w), from = shift(to, -6);
          const s = sumDays(await getDays(from, to));
          points.push({ label: frShort(from).slice(0, 5), value: Math.round(s.modes?.eat_in?.[1] ?? 0), compare: Math.round((s.modes?.takeaway?.[1] ?? 0) + (s.modes?.delivery?.[1] ?? 0)) });
        }
        return { kind: "series", unit: "€", legend: ["Sur place", "À emporter"], points };
      }
      if (key === "sales.hourly") {
        // Aujourd'hui s'il y a déjà des commandes, sinon la dernière journée travaillée.
        const days = await getDays(shift(today, -7), today);
        const last = [...days].reverse().find(({ s: d }) => d.orders > 0);
        if (!last) return { kind: "empty", reason: "Aucune commande cette semaine" };
        const hours = Array.from({ length: 14 }, (_, i) => i + 10);
        const m = new URLSearchParams(query ?? "").get("m") ?? "orders";
        const arr = m === "covers" ? last.s.hoursCovers : m === "ca" ? last.s.hoursCa : last.s.hours;
        const what = m === "covers" ? "couverts" : m === "ca" ? "€" : "commandes";
        return { kind: "series", unit: last.day === realToday ? `${what} aujourd'hui` : `${what} · ${dayLabel(last.day)}`, points: hours.map((h) => ({ label: `${h}h`, value: Math.round(arr?.[h] ?? 0) })) };
      }
      // Période réglable sur le bloc (1, 7 ou 30 jours) ; sinon ?days= dans la source ; sinon 30 jours.
      const q = new URLSearchParams(query ?? "");
      const days = [1, 7, 30, 90].includes(Number(opts.days)) ? Number(opts.days) : Number(q.get("days")) || 30;
      const span = days === 1 ? "aujourd'hui" : `${days} jours`;
      if (key === "sales.top30" || key === "sales.top") {
        const cat = (q.get("cat") ?? "") as Category | "";
        const monthScope = q.get("scope") === "month" && !opts.days;
        const total = sumDays(await getDays(...(monthScope ? monthSpan(today, realToday) : [shift(today, -(days - 1)), today] as [string, string])));
        const cats = cat ? await getCategories() : null;
        const by = (opts.by ?? q.get("by") ?? "ca") === "qty" ? 0 : 1;
        const items = Object.entries(total.items)
          .filter(([name]) => !cats || categoryOfItem(name, cats) === cat)
          .sort((a, b) => b[1][by] - a[1][by])
          .slice(0, Math.min(20, Number(q.get("n")) || 8));
        return items.length
          ? { kind: "list", items: items.map(([label, [n, t]]) => ({ label, value: by === 0 ? `${n.toLocaleString("fr-FR")} vendus · ${Math.round(t).toLocaleString("fr-FR")} €` : `${Math.round(t).toLocaleString("fr-FR")} € · ${n.toLocaleString("fr-FR")} vendus` })) }
          : { kind: "empty", reason: `Aucune vente${cat ? ` en ${CATEGORY_LABEL[cat as Category]?.toLowerCase() ?? cat}` : ""} (${monthScope ? "ce mois-là" : span})` };
      }
      // Détail des ventes par article sur une période libre, avec filtres (pour le chat et les blocs).
      if (key === "sales.items") {
        const to = q.get("to") ?? today;
        const from = q.get("from") ?? shift(to, -((Number(q.get("days")) || 30) - 1));
        const rows = await itemRows(from, to, { mode: q.get("mode") ?? undefined, terms: splitTerms(q.get("q")), cat: q.get("cat") ?? undefined });
        const by = (opts.by ?? q.get("by")) === "qty" ? 1 : 2;
        rows.sort((a, b) => b[by] - a[by]);
        const tq = rows.reduce((a, r) => a + r[1], 0), tc = rows.reduce((a, r) => a + r[2], 0);
        if (!rows.length) return { kind: "empty", reason: `Aucune vente trouvée du ${frShort(from)} au ${frShort(to)}` };
        return { kind: "list", items: [
          { label: `Total du ${frShort(from)} au ${frShort(to)} · ${rows.length} articles`, value: `${tq.toLocaleString("fr-FR")} vendus · ${eur0(tc)}` },
          ...rows.slice(0, Math.min(40, Number(q.get("n")) || 12)).map(([name, n, t]) => ({ label: name, value: `${n.toLocaleString("fr-FR")} vendus · ${eur0(t)}` })),
        ] };
      }
      // Comparaison de groupes d'articles avec l'an dernier (même jours de la semaine) ou la période précédente.
      if (key === "sales.compare") {
        const n = Number(q.get("days")) || 30;
        const to = q.get("to") ?? today;
        const from = q.get("from") ?? shift(to, -(n - 1));
        const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
        const back = q.get("vs") === "previous" ? span : 364;
        const pFrom = shift(from, -back), pTo = shift(to, -back);
        const mode = q.get("mode") ?? undefined;
        const groups = (q.get("groups") ?? "").split(";").map((g) => g.trim()).filter(Boolean).map((g) => {
          const [label, terms] = g.includes(":") ? [g.slice(0, g.indexOf(":")), g.slice(g.indexOf(":") + 1)] : [g, g];
          return { label: label.trim(), terms: splitTerms(terms) };
        });
        if (!groups.length) groups.push({ label: "Tout", terms: [] });
        const items = [{ label: `Période : ${frShort(from)} → ${frShort(to)}${mode ? ` · ${mode}` : ""}`, value: `comparée au ${frShort(pFrom)} → ${frShort(pTo)}` }];
        let a = [0, 0], b = [0, 0];
        for (const g of groups) {
          const [now, before] = await Promise.all([itemRows(from, to, { mode, terms: g.terms }), itemRows(pFrom, pTo, { mode, terms: g.terms })]);
          const qn = now.reduce((x, r) => x + r[1], 0), cn = now.reduce((x, r) => x + r[2], 0);
          const qb = before.reduce((x, r) => x + r[1], 0), cb = before.reduce((x, r) => x + r[2], 0);
          a = [a[0] + qn, a[1] + cn]; b = [b[0] + qb, b[1] + cb];
          items.push({ label: g.label, value: `${qn} vendus · ${eur0(cn)} (avant : ${qb} · ${eur0(cb)}) → CA ${pct(cn, cb)}, quantités ${pct(qn, qb)}` });
        }
        if (groups.length > 1) items.push({ label: "Ensemble", value: `${a[0]} vendus · ${eur0(a[1])} (avant : ${b[0]} · ${eur0(b[1])}) → CA ${pct(a[1], b[1])}` });
        return { kind: "list", items };
      }
      if (key === "sales.tags") {
        const c = await getCatalog();
        return { kind: "list", items: c.tagNames.map((t) => ({ label: t, value: "" })) };
      }
      if (key === "sales.categories") {
        const total = sumDays(await getDays(shift(today, -(days - 1)), today));
        const cats = await getCategories();
        const sum: Partial<Record<Category, number>> = {};
        for (const [name, [, t]] of Object.entries(total.items)) { const c = categoryOfItem(name, cats); sum[c] = (sum[c] ?? 0) + t; }
        const points = (Object.entries(sum) as Array<[Category, number]>).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({ label: CATEGORY_LABEL[c], value: Math.round(v) }));
        return points.length ? { kind: "series", unit: "€", points } : { kind: "empty", reason: `Aucune vente (${span})` };
      }
    }
    // Vue téléphone : le service de ce soir (et de ce midi), prévu contre déjà servi.
    if (key === "forecast.tonight") {
      const [f] = await forecastWeek(realToday, 1);
      if (!f || f.closed) return { kind: "empty", reason: `Fermé aujourd'hui${f?.notes.length ? ` (${f.notes.join(", ")})` : ""}` };
      const now = (await getDays(realToday, realToday))[0].s;
      const midiNow = serviceOf(now, "midi").covers, soirNow = serviceOf(now, "soir").covers;
      const h = parisHour();
      const items: Array<{ label: string; value?: string; tone?: "bad" | "warn" | "good" }> = [];
      if (f.soir.covers) items.push({ label: "Prévu ce soir", value: `${f.soir.covers} couverts (${f.soir.low}–${f.soir.high})` });
      if (h >= 16 && f.soir.covers) items.push({ label: "Déjà servis ce soir", value: `${soirNow} couverts`, tone: soirNow >= f.soir.low ? "good" : undefined });
      if (f.midi.covers) items.push({ label: h < 16 ? "Prévu ce midi" : "Ce midi", value: h < 16 ? `${f.midi.covers} couverts · ${midiNow} déjà servis` : `${midiNow} servis pour ${f.midi.covers} prévus`, tone: h >= 16 ? (midiNow >= f.midi.low ? "good" : "warn") : undefined });
      if (f.notes.length || f.weather) items.push({ label: "À savoir", value: [f.weather ? `${f.weather.label}, ${f.weather.tmax}°` : "", ...f.notes].filter(Boolean).join(" · ") });
      return { kind: "list", items };
    }
    // Vue téléphone : ce qui demande une action.
    if (key === "alerts.today") {
      const items: Array<{ label: string; value?: string; tone?: "bad" | "warn" | "good" }> = [];
      const y = shift(realToday, -1);
      try {
        const [{ s: yd }] = await getDays(y, y);
        if (yd.orders) { const { getClosures } = await import("../connectors/zelty"); const z = await getClosures(y, y); if (!z[y]) items.push({ label: "Caisse d'hier non clôturée", value: `${Math.round(yd.ca).toLocaleString("fr-FR")} € sans Z`, tone: "bad" }); }
      } catch { /* caisse indisponible : on passe */ }
      const { listClosures } = await import("../closures");
      for (const c of await listClosures()) if (c.to >= realToday && c.from <= shift(realToday, 14)) items.push({ label: c.label || "Fermeture", value: `du ${frShort(c.from)} au ${frShort(c.to)}`, tone: "warn" });
      for (const c of await kvGet<Array<{ name: string; end: string; notice?: string; status?: string }>>("contracts", [])) {
        if (!c.end || /résili/i.test(c.status ?? "") && c.status !== "à résilier") continue;
        const months = Number(((c.notice ?? "").match(/(\d+)\s*mois/) ?? [])[1] ?? 0), dd = Number(((c.notice ?? "").match(/(\d+)\s*jours?/) ?? [])[1] ?? 0);
        const d = new Date(c.end + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - months); d.setUTCDate(d.getUTCDate() - dd);
        const limit = d.toISOString().slice(0, 10);
        if (limit >= realToday && limit <= shift(realToday, 30)) items.push({ label: `Contrat ${c.name}`, value: `à résilier avant le ${frShort(limit)}`, tone: "warn" });
      }
      if (connected.sheet()) {
        try {
          const lines = (await readInvoiceLines()).sort((a, b) => a.date.localeCompare(b.date));
          const last = new Map<string, number>(); const hikes: string[] = [];
          for (const l of lines) { const k = `${l.supplier}|${l.product}`; const p = last.get(k); if (p && l.date >= shift(realToday, -7) && l.unitPrice >= p * 1.05) hikes.push(`${l.product} +${Math.round(((l.unitPrice - p) / p) * 100)} %`); last.set(k, l.unitPrice); }
          if (hikes.length) items.push({ label: `${hikes.length} hausse${hikes.length > 1 ? "s" : ""} de prix cette semaine`, value: hikes.slice(0, 2).join(", "), tone: "warn" });
        } catch { /* factures indisponibles */ }
      }
      return items.length ? { kind: "list", items } : { kind: "list", items: [{ label: "Rien à signaler", tone: "good" }] };
    }
    if (key === "forecast.week" || key === "forecast.tomorrow") {
      const days = await forecastWeek(undefined, key === "forecast.week" ? 7 : 1);
      const icon = (l?: string) => (!l ? "" : /pluie|averse|orage|bruine/.test(l) ? "☂ " : /soleil|peu nuageux/.test(l) ? "☀ " : "☁ ");
      return {
        kind: "table",
        columns: ["Jour", "Midi", "Soir", "CA attendu"],
        rows: days.map((d) => ({
          tone: d.closed ? "muted" : d.notes.length ? "warn" : undefined,
          cells: d.closed
            ? [`${icon(d.weather?.label)}${dayLabel(d.date)}`, "fermé", "fermé", "—"]
            : [`${icon(d.weather?.label)}${dayLabel(d.date)}${d.weather ? ` · ${d.weather.tmax}°` : ""}${d.notes.length ? ` · ${d.notes.join(", ")}` : ""}`,
               d.midi.covers ? `${d.midi.covers} (${d.midi.low}–${d.midi.high})` : "—",
               d.soir.covers ? `${d.soir.covers} (${d.soir.low}–${d.soir.high})` : "—",
               `${Math.round((d.midi.ca + d.soir.ca) / 10) * 10} €`],
        })),
        note: "Couverts attendus (fourchette). Calcul : 6 dernières semaines, mêmes jours des 2 années passées, vacances zone B, fériés et météo.",
      };
    }
    if (key === "forecast.accuracy") {
      const rows = await forecastAccuracy(14);
      if (!rows.length) return { kind: "empty", reason: "Les prévisions sont enregistrées à partir d'aujourd'hui : la comparaison apparaîtra dès demain." };
      const err = rows.filter((r) => r.actual > 0).map((r) => Math.abs(r.predicted - r.actual) / r.actual);
      const mape = err.length ? Math.round((err.reduce((a, b) => a + b, 0) / err.length) * 100) : null;
      // « Réel » = chiffre réel ; l'écart se mesure sur réel + incidence quand un incident a été noté.
      const inc = await incidentsOn(rows.map((r) => r.date));
      return {
        kind: "table", columns: ["Jour", "Prévu", "Réel", "Écart"],
        rows: rows.map((r) => {
          const li = inc.get(r.date) ?? [];
          const lost = li.reduce((a, i) => a + (i.impact?.covers ?? 0), 0);
          return { cells: [`${dayLabel(r.date)}${li.length ? ` · ${li.map((i) => i.text).join(", ")}` : ""}`, String(r.predicted), lost ? `${r.actual - lost} (+${lost} incident)` : String(r.actual), r.actual ? `${r.predicted >= r.actual ? "+" : ""}${Math.round(((r.predicted - r.actual) / r.actual) * 100)} %` : "—"], tone: li.length ? "muted" as const : undefined };
        }),
        note: mape !== null ? `Écart moyen : ${mape} % (couverts de la journée ; les jours avec incident comptent avec leur incidence)` : undefined,
      };
    }
    if (key.startsWith("forecast.") && ["forecast.metrics", "forecast.items", "forecast.hours", "forecast.ca7", "forecast.reliability"].includes(key)) {
      // Prévisions multiples, gardées 30 min (même calcul pour tous les blocs de la page).
      type Cached = { at: number; day: string; data: DayPrediction[] };
      let cached = await kvGet<Cached | null>("pred:cache", null);
      if (!cached || cached.day !== realToday || Date.now() - cached.at > 30 * 60_000 || opts.fresh) {
        cached = { at: Date.now(), day: realToday, data: await predictDays(shift(realToday, 1), 7) };
        await kvSet("pred:cache", cached);
      }
      const week = cached.data;
      const tomorrow = week[0];
      const corr = await corrections();
      const fmt = (m: Metric, v: number) => METRICS[m].unit === "€" ? `${Math.round(v).toLocaleString("fr-FR")} €` : String(Math.round(v));
      const reliab = (m: Metric) => corr.error[m] === null ? "en apprentissage" : `± ${Math.round((corr.error[m] as number) * 100)} % (${corr.samples[m]} j)`;
      if (key === "forecast.metrics") {
        if (tomorrow.closed) return { kind: "empty", reason: `Demain : fermé (${tomorrow.notes.join(", ")})` };
        return {
          kind: "table", columns: ["Demain", "Prévu", "Fiabilité"],
          rows: (Object.keys(METRICS) as Metric[]).map((m) => ({ cells: [METRICS[m].label, fmt(m, tomorrow.values[m]), reliab(m)], tone: corr.error[m] !== null && (corr.error[m] as number) > 0.25 ? "warn" as const : undefined })),
          note: `${dayLabel(tomorrow.date)}${tomorrow.notes.length ? ` · ${tomorrow.notes.join(" · ")}` : ""}. Estimations, pas des chiffres réels.`,
        };
      }
      if (key === "forecast.items") {
        const tot = new Map<string, number>();
        for (const d of week) for (const [n, q] of Object.entries(d.items)) tot.set(n, (tot.get(n) ?? 0) + q);
        const last7 = sumDays(await getDays(shift(realToday, -7), shift(realToday, -1)));
        const n = Number(new URLSearchParams(query ?? "").get("n")) || 15;
        const rows = [...tot.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, q]) => {
          const was = last7.items[name]?.[0] ?? 0;
          return { cells: [name, String(Math.round(q)), String(was), was ? `${q >= was ? "+" : ""}${Math.round(((q - was) / was) * 100)} %` : "—"] };
        });
        return rows.length ? { kind: "table", columns: ["Article", "Prévu 7 j", "7 derniers j", "Écart"], rows, note: "Quantités estimées d'après les mêmes jours des semaines passées et les couverts prévus." } : { kind: "empty", reason: "Pas assez d'historique" };
      }
      if (key === "forecast.hours") {
        const day = week.find((d) => !d.closed);
        if (!day) return { kind: "empty", reason: "Fermé les 7 prochains jours" };
        const pts = day.hours.map((v, h) => ({ label: `${h}h`, value: Math.round(v) })).filter((p, h) => day.hours.slice(h).some((x) => x > 0) && day.hours.slice(0, h + 1).some((x) => x > 0));
        return { kind: "series", unit: "couverts", points: pts, legend: [`Couverts prévus · ${dayLabel(day.date)}`, ""] };
      }
      if (key === "forecast.ca7") {
        const ly = await getDays(shift(week[0].date, -364), shift(week[week.length - 1].date, -364));
        return { kind: "series", unit: "€", legend: ["Prévu", "Même jour N-1"], points: week.map((d, i) => ({ label: dayLabel(d.date), value: Math.round(d.values.ca), compare: Math.round(ly[i]?.s.ca ?? 0) })) };
      }
      if (key === "forecast.reliability") {
        return {
          kind: "table", columns: ["Chiffre", "Écart moyen", "Jours comparés", "Correctif appliqué"],
          rows: (Object.keys(METRICS) as Metric[]).map((m) => ({ cells: [METRICS[m].label, corr.error[m] === null ? "—" : `${Math.round((corr.error[m] as number) * 100)} %`, String(corr.samples[m]), corr.factor[m] === 1 ? (corr.samples[m] < 7 ? "dès 7 jours" : "aucun") : `${corr.factor[m] > 1 ? "+" : ""}${Math.round((corr.factor[m] - 1) * 100)} %` ] })),
          note: "Chaque prévision faite la veille est comparée au réel ; le calcul corrige ensuite ses écarts habituels (28 derniers jours).",
        };
      }
    }
    if (key === "incidents.recent") {
      const list = (await incidentsWithImpact()).filter((i) => i.date >= shift(realToday, -60)).slice(0, 12);
      if (!list.length) return { kind: "empty", reason: "Aucun incident noté sur les 60 derniers jours." };
      return { kind: "list", items: list.map((i) => ({ label: `${frShort(i.date)} · ${i.service === "jour" ? "journée" : i.service}`, value: `${i.text}${i.impact ? ` — ${i.impact.detail}` : ""}`, tone: "warn" as const })) };
    }
    if (key === "fiches.ratios") {
      const o = await fichesOverview();
      const rows = Object.keys(o.fiches).filter((d) => o.fiches[d].lines.length).map((d) => ({ d, c: o.calcs[d], st: o.stats.list.find((x) => x.dish === d) })).sort((a, b) => b.c.ratioIn - a.c.ratioIn);
      if (!rows.length) return { kind: "empty", reason: "Aucune fiche technique encore : elles se remplissent dans Recettes & fiches." };
      const pc = (r: number) => `${(r * 100).toFixed(1).replace(".", ",")} %`;
      return { kind: "list", items: rows.map(({ d, c, st }) => ({ label: `${d}${c.missing.length ? " (prix manquant)" : ""}`, value: `${pc(c.ratioIn)} · marge ${c.marginIn.toFixed(2).replace(".", ",")} €${st ? ` · ${st.qty} vendus / 30 j` : ""}`, tone: c.ratioIn > 0.28 ? "bad" as const : c.missing.length ? "warn" as const : "good" as const })) };
    }
    if (key === "weather.forecast") {
      const days = await getForecast(7);
      return { kind: "list", items: days.map((d) => ({ label: new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }), value: `${d.label} · ${d.tmax}° · pluie ${d.rain}%`, tone: d.rain >= 60 ? "warn" : undefined })) };
    }
    if (key.startsWith("purchases.")) {
      if (!connected.sheet()) return { kind: "empty", reason: "Feuille des factures pas encore connectée" };
      if (key === "purchases.bySupplier") {
        const since = iso(daysAgo(90));
        const map = new Map<string, number>();
        (await readInvoiceTotals()).filter((t) => t.date >= since).forEach((t) => map.set(t.supplier, (map.get(t.supplier) ?? 0) + t.amountTTC));
        const points = [...map.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value: Math.round(value) }));
        return points.length ? { kind: "series", unit: "€ TTC", points } : { kind: "empty", reason: "Aucune facture sur les 3 derniers mois" };
      }
      const lines = await readInvoiceLines();
      if (key === "purchases.priceChanges") {
        const last = new Map<string, { prev?: number; prevDate?: string; cur: number; date: string; unit: string }>();
        [...lines].sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => {
          const k = `${l.product} · ${l.supplier}`;
          const p = last.get(k);
          last.set(k, { prev: p?.cur, prevDate: p?.date, cur: l.unitPrice, date: l.date, unit: l.unit });
        });
        const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
        const items = [...last.entries()]
          .filter(([, v]) => v.prev && v.prev !== v.cur)
          .map(([label, v]) => ({ label, v, pct: ((v.cur - (v.prev as number)) / (v.prev as number)) * 100 }))
          .filter((x) => Math.abs(x.pct) >= 5)
          .sort((a, b) => b.pct - a.pct)
          .map(({ label, v, pct }) => ({
            label: `${label}${v.unit ? ` (${v.unit})` : ""} · ${frShort(v.prevDate!)} → ${frShort(v.date)}`,
            value: `${eur(v.prev!)} → ${eur(v.cur)} HT (${pct > 0 ? "+" : ""}${pct.toFixed(1)} %)`,
            tone: (pct > 0 ? "bad" : "good") as "bad" | "good",
          }));
        return items.length ? { kind: "list", items } : { kind: "empty", reason: "Aucune variation de plus de 5 %" };
      }
    }
    if (key === "contracts.upcoming") {
      const list = await kvGet<Array<{ name: string; end: string; status: string }>>("contracts", []);
      if (!list.length) return { kind: "empty", reason: "Aucun contrat enregistré" };
      return { kind: "list", items: [...list].sort((a, b) => a.end.localeCompare(b.end)).slice(0, 6).map((c) => ({ label: c.name, value: frShort(c.end), tone: c.status === "à résilier" ? "warn" : undefined })) };
    }
    if (key === "calendar.next") {
      const notes = await kvGet<Array<{ date: string; text: string; author: string; category?: string; visibility?: string }>>("notes:calendar", []);
      const today = viewDay;
      const next = notes.filter((n) => n.date >= today && (n.visibility ?? "tous") === "tous").sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
      const tone = (c?: string) => (c === "urgent" ? "bad" : c === "verifier" ? "warn" : undefined);
      return next.length
        ? { kind: "list", items: next.map((n) => ({ label: `${categoryOf(n.category) ? `${categoryOf(n.category)!.label} · ` : ""}${n.text}`, value: `${frShort(n.date)} · ${n.author}`, tone: tone(n.category) })) }
        : { kind: "empty", reason: "Aucune note à venir" };
    }
    return { kind: "empty", reason: `Source inconnue : ${key}` };
  } catch (e) {
    return { kind: "empty", reason: e instanceof Error ? e.message : "Erreur de chargement" };
  }
}

const fmtShort = (n: number) => Math.round(n).toLocaleString("fr-FR");

/** Liste lisible des sources, donnée au chat pour qu'il sache quoi brancher. */
export const SOURCE_CATALOG = `
sales.today.ca | sales.today.covers | sales.today.avg | sales.today.orders : chiffres du jour en cours (kpi)
sales.today.surplace.ca | sales.today.surplace.orders | sales.today.emporter.ca | sales.today.emporter.orders | sales.today.livraison.ca … (aussi .covers et .avg) : chiffres du jour par mode de vente Zelty (kpi) ; mêmes clés avec sales.month.* pour le mois
sales.modes.today | sales.modes.month : répartition sur place / à emporter / livraison, commandes et CA (list)
sales.month.ca | sales.month.covers | sales.month.avg | sales.month.orders : chiffres du mois (kpi)
sales.daily7 | sales.daily30 : CA par jour (series)
sales.hourly : commandes par heure, aujourd'hui ou dernier jour travaillé (series) ; sales.hourly?m=covers pour les couverts, ?m=ca pour le CA
sales.hours.today : détail heure par heure du jour : commandes, couverts et CA (list)
sales.today.since.covers?h=18 | sales.today.since.orders?h=18 | sales.today.since.ca?h=18 : total du jour depuis une heure donnée (kpi), ex. le service du soir
sales.top30 : top ventes des 30 derniers jours, tous articles (list) ; sales.top?scope=month : top du mois civil (du 1er à la fin du mois du jour affiché), combinable avec &cat=
sales.top?cat=boissons | sales.top?cat=plats | sales.top?cat=entrees | sales.top?cat=formules | sales.top?cat=desserts | sales.top?cat=boutique : top ventes d'une catégorie Zelty (list) ; ajouter &by=qty pour classer par quantité, &n=10 pour le nombre de lignes
sales.categories : CA par catégorie (plats, boissons, desserts…) (series, idéal en anneau)
sales.items?from=AAAA-MM-JJ&to=AAAA-MM-JJ&q=whisky|saké&mode=emporter&cat=boutique&by=ca&n=20 : ventes par article sur n'importe quelle période (années passées comprises), quantités ET CA, avec total ; q = mots du nom (séparés par |) ou catégories Zelty préfixées par # (ex. q=#Vaisselle|#Ustensiles) ; mode = surplace | emporter | livraison ; days=30 à la place de from (list)
sales.compare?groups=Whisky:whisky;Saké:sake;Vaisselle:vaisselle,ustensile,#Ustensiles&days=30&mode=emporter&vs=lastyear : compare des groupes d'articles (quantités et CA) avec la même période l'an dernier (vs=lastyear, mêmes jours de la semaine) ou la période précédente (vs=previous) ; from/to possibles (list)
sales.tags : noms des catégories Zelty du catalogue, à utiliser avec # (list)
forecast.week : prévision de fréquentation des 7 prochains jours, couverts midi / soir avec fourchette et CA attendu (table)
forecast.tomorrow : prévision de demain (table)
forecast.accuracy : prévu (la veille) contre réel sur 14 jours (table)
forecast.metrics : prévisions de demain pour 8 chiffres (couverts, CA, commandes, ticket moyen, emporter, boissons, desserts, boutique) avec leur fiabilité (table)
forecast.items : articles attendus sur les 7 prochains jours (?n=15) comparés aux 7 derniers jours (table)
forecast.hours : couverts prévus heure par heure le prochain jour ouvert (series)
forecast.ca7 : CA prévu jour par jour sur 7 jours, avec le même jour N-1 (series)
incidents.recent : incidents notés (pas de gaz, rupture, coupure…) et leur incidence estimée, 60 derniers jours (list)
fiches.ratios : ratio matière et marge par plat, d'après les fiches techniques (list)
forecast.tonight : service de ce soir et de ce midi, prévu contre déjà servi (list)
alerts.today : ce qui demande une action (caisse non clôturée, fermetures, contrats, hausses de prix) (list)
forecast.reliability : fiabilité de chaque prévision (écart moyen, jours comparés, correctif) (table)
sales.heatmap?weeks=8&m=covers : affluence moyenne jours × heures (m = covers, orders ou ca) (heatmap)
sales.modes.weekly?weeks=12 : CA sur place et à emporter semaine par semaine (series à 2 courbes)
→ sales.daily7 et sales.daily30 comparent aussi à l'an dernier (2e courbe) ; les chiffres du jour et du mois (sales.today.*, sales.month.*) donnent l'an dernier, l'objectif (= l'an dernier) et, pour le mois, la projection de fin de mois
→ Pour sales.top*, sales.top30 et sales.categories, la période se fixe avec period = 1 (jour), 7 (semaine) ou 30 (mois) ; « top boissons de la semaine » = period 7, sans sélecteur. Ajoute period_picker = true seulement si l'utilisateur demande un sélecteur.
sales.query?from=AAAA-MM-JJ&to=AAAA-MM-JJ&group=day|month&item=mot : ventes libres ; avec item = quantités vendues des articles contenant ce mot (series)
weather.forecast : météo 7 jours (list)
purchases.bySupplier : dépenses TTC par fournisseur sur 3 mois, d'après l'échéancier (series)
purchases.priceChanges : hausses/baisses de prix d'achat (list)
contracts.upcoming : prochaines échéances de contrats (list)
calendar.next : prochaines notes du calendrier (list)
`.trim();
