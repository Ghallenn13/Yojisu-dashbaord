// Prévisions multiples (page Prévisions) : la même méthode que la fréquentation, appliquée à plusieurs chiffres,
// avec mémoire des prévisions faites la veille et correction automatique des écarts habituels.
//
// Pour chaque chiffre d'une journée :
// - moyenne (sans les extrêmes) des mêmes jours de la semaine sur les 6 dernières semaines ouvertes ;
// - mêlée au même jour N-1 / N-2 corrigé de la tendance, avec plus de poids en vacances et autour des fériés ;
// - multipliée par un correctif appris : médiane de (réel ÷ prévu) sur les 28 derniers jours évalués (dès 7 jours).
import { getDays, getCategories, categoryOfItem, parisToday, type Category, type DaySummary } from "./connectors/zelty";
import { closedChecker } from "./closures";
import { applyIncidents } from "./incidents";
import { publicHoliday, schoolHoliday } from "./forecast";
import { kvGetMany, kvSet } from "./store";

export const METRICS = {
  covers: { label: "Couverts", unit: "" },
  ca: { label: "CA TTC", unit: "€" },
  orders: { label: "Commandes", unit: "" },
  avg: { label: "Ticket moyen", unit: "€" },
  takeaway: { label: "CA à emporter", unit: "€" },
  boissons: { label: "CA boissons", unit: "€" },
  desserts: { label: "CA desserts", unit: "€" },
  boutique: { label: "CA boutique", unit: "€" },
} as const;
export type Metric = keyof typeof METRICS;
export type DayPrediction = { date: string; closed: boolean; values: Record<Metric, number>; hours: number[]; items: Record<string, number>; notes: string[]; madeAt: string };

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const trimmedMean = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const t = s.length >= 5 ? s.slice(1, -1) : s;
  return t.reduce((a, b) => a + b, 0) / t.length;
};
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Les chiffres d'une journée réelle. */
export function metricsOf(d: DaySummary, cats: Record<string, Category>): Record<Metric, number> {
  const byCat: Partial<Record<Category, number>> = {};
  for (const [name, [, t]] of Object.entries(d.items)) { const c = categoryOfItem(name, cats); byCat[c] = (byCat[c] ?? 0) + t; }
  const eatIn = d.modes?.eat_in?.[1] ?? 0;
  return {
    covers: d.covers, ca: d.ca, orders: d.orders, avg: d.orders ? d.ca / d.orders : 0,
    takeaway: Math.max(0, d.ca - eatIn), boissons: byCat.boissons ?? 0, desserts: byCat.desserts ?? 0, boutique: byCat.boutique ?? 0,
  };
}

async function hist(from: string, to: string): Promise<Map<string, DaySummary>> {
  const out = new Map<string, DaySummary>();
  for (let a = from; a <= to; a = shift(a, 31)) {
    const b = shift(a, 30) < to ? shift(a, 30) : to;
    for (const { day, s } of await getDays(a, b)) out.set(day, s);
  }
  return applyIncidents(out); // incidents : réel + incidence
}

/** Correctif appris par chiffre : médiane réel ÷ prévu sur les 28 derniers jours (borné à ±25 %). */
export async function corrections(): Promise<{ factor: Record<Metric, number>; samples: Record<Metric, number>; error: Record<Metric, number | null> }> {
  const today = parisToday();
  const dates = Array.from({ length: 28 }, (_, i) => shift(today, -(i + 1)));
  const preds = await kvGetMany<DayPrediction>(dates.map((d) => `pred:v2:${d}`));
  const factor = {} as Record<Metric, number>, samples = {} as Record<Metric, number>, error = {} as Record<Metric, number | null>;
  const have = dates.filter((d) => preds[`pred:v2:${d}`] && !preds[`pred:v2:${d}`].closed);
  const real = have.length ? await hist(have[have.length - 1], have[0]) : new Map<string, DaySummary>();
  const cats = await getCategories().catch(() => ({} as Record<string, Category>));
  for (const m of Object.keys(METRICS) as Metric[]) {
    const ratios: number[] = [], errs: number[] = [];
    for (const d of have) {
      const r = real.get(d);
      if (!r || !r.orders) continue;
      const actual = metricsOf(r, cats)[m], p = preds[`pred:v2:${d}`].values[m];
      if (p > 0 && actual > 0) { ratios.push(actual / p); errs.push(Math.abs(actual - p) / actual); }
    }
    samples[m] = ratios.length;
    factor[m] = ratios.length >= 7 ? Math.min(1.25, Math.max(0.8, median(ratios))) : 1;
    error[m] = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null;
  }
  return { factor, samples, error };
}

/** Prévisions jour par jour, du `start` inclus sur `days` jours. */
export async function predictDays(start = shift(parisToday(), 1), days = 7): Promise<DayPrediction[]> {
  const today = parisToday();
  const targets = Array.from({ length: days }, (_, i) => shift(start, i));
  const recentFrom = shift(today, -7 * 7), recentTo = shift(today, -1);
  const [recent, closedOn, cats, corr] = await Promise.all([hist(recentFrom, recentTo), closedChecker(), getCategories().catch(() => ({} as Record<string, Category>)), corrections()]);
  // N-1 / N-2 et tendance des 28 derniers jours.
  const last = targets[targets.length - 1];
  const lyHist = new Map<string, DaySummary>([...(await hist(shift(start, -364), shift(last, -364))), ...(await hist(shift(start, -728), shift(last, -728)))]);
  const trendNow = await hist(shift(today, -28), shift(today, -1)), trendLy = await hist(shift(today, -28 - 364), shift(today, -1 - 364));
  const sumM = (h: Map<string, DaySummary>, m: Metric) => [...h.values()].filter((s) => s.orders).reduce((a, s) => a + metricsOf(s, cats)[m], 0);

  const out: DayPrediction[] = [];
  for (const t of targets) {
    const notes: string[] = [];
    const shut = closedOn(t);
    const zero = Object.fromEntries(Object.keys(METRICS).map((k) => [k, 0])) as Record<Metric, number>;
    if (shut) { out.push({ date: t, closed: true, values: zero, hours: Array(24).fill(0), items: {}, notes: [shut.label || "fermeture"], madeAt: new Date().toISOString() }); continue; }
    const same = Array.from({ length: 7 }, (_, k) => recent.get(shift(t, -7 * (k + 1)))).filter((x): x is DaySummary => !!x);
    const open = same.filter((s) => s.orders > 0);
    if (open.length < Math.ceil(same.length / 2)) { out.push({ date: t, closed: true, values: zero, hours: Array(24).fill(0), items: {}, notes: ["fermé d'habitude ce jour-là"], madeAt: new Date().toISOString() }); continue; }
    const ph = publicHoliday(t), sh = schoolHoliday(t);
    if (ph) notes.push(ph);
    if (sh) notes.push(sh);
    const special = !!ph || !!sh || [-1, 1].some((n) => publicHoliday(shift(t, n)));
    const ly = [lyHist.get(shift(t, -364)), lyHist.get(shift(t, -728))].filter((x): x is DaySummary => !!x && x.orders > 0);
    const values = {} as Record<Metric, number>;
    for (const m of Object.keys(METRICS) as Metric[]) {
      if (m === "avg") continue;
      const r = trimmedMean(open.map((s) => metricsOf(s, cats)[m]));
      const before = sumM(trendLy, m), trend = before > 0 ? Math.min(1.6, Math.max(0.6, sumM(trendNow, m) / before)) : 1;
      const l = ly.length ? ly.reduce((a, s, i) => a + metricsOf(s, cats)[m] * (i === 0 ? trend : trend * trend), 0) / ly.length : 0;
      const w = !ly.length ? 0 : special ? 0.65 : 0.35;
      values[m] = r2(((1 - w) * r + w * (l || r)) * corr.factor[m]);
    }
    values.avg = r2(values.orders ? values.ca / values.orders : 0);
    if (corr.samples.covers >= 7 && corr.factor.covers !== 1) notes.push(`corrigé de ${Math.round((corr.factor.covers - 1) * 100)} % (écarts passés)`);
    // Heures : profil moyen des mêmes jours, mis à l'échelle des couverts prévus.
    const prof = Array.from({ length: 24 }, (_, h) => trimmedMean(open.map((s) => s.hoursCovers?.[h] ?? 0)));
    const tot = prof.reduce((a, b) => a + b, 0) || 1;
    const hours = prof.map((p) => Math.round((p / tot) * values.covers * 10) / 10);
    // Articles : quantités moyennes des mêmes jours, mises à l'échelle des couverts prévus.
    const meanCovers = trimmedMean(open.map((s) => s.covers)) || 1;
    const scale = values.covers / meanCovers;
    const names = new Set(open.flatMap((s) => Object.keys(s.items)));
    const items: Record<string, number> = {};
    for (const n of names) { const q = trimmedMean(open.map((s) => s.items[n]?.[0] ?? 0)) * scale; if (q >= 0.5) items[n] = Math.round(q * 10) / 10; }
    out.push({ date: t, closed: false, values, hours, items, notes, madeAt: new Date().toISOString() });
  }
  // Mémorise la prévision faite la veille (une seule fois par jour visé) pour la comparer ensuite au réel.
  const tomorrow = shift(today, 1);
  const f = out.find((x) => x.date === tomorrow);
  if (f) {
    const key = `pred:v2:${tomorrow}`;
    const existing = await kvGetMany<DayPrediction>([key]);
    if (!existing[key]) await kvSet(key, { ...f, items: Object.fromEntries(Object.entries(f.items).sort((a, b) => b[1] - a[1]).slice(0, 40)) }).catch(() => {});
  }
  return out;
}
