// Prévision de fréquentation (couverts et CA, midi / soir) pour les 7 prochains jours.
// Méthode :
// - les mêmes jours de la semaine des 6 dernières semaines (moyenne sans les extrêmes) ;
// - le même jour l'an dernier et il y a 2 ans (364 / 728 jours, même jour de la semaine), corrigé de la tendance
//   (28 derniers jours comparés aux mêmes 28 jours de l'an dernier) ;
// - plus de poids à l'an dernier pendant les vacances scolaires (zone B) et autour des jours fériés ;
// - effet de la pluie mesuré sur ton propre historique (calculé chaque nuit), appliqué si la météo annonce de la pluie.
import { env } from "./env";
import { getDays, sumDays, parisToday, type DaySummary } from "./connectors/zelty";
import { closedChecker } from "./closures";
import { applyIncidents } from "./incidents";
import { kvGet, kvGetMany, kvSet } from "./store";

export type Service = "midi" | "soir";
export type ServiceForecast = { covers: number; ca: number; low: number; high: number };
export type DayForecast = {
  date: string; closed: boolean; midi: ServiceForecast; soir: ServiceForecast;
  weather?: { label: string; tmax: number; rainMm: number; rainProb: number };
  notes: string[];
};
export type WeatherModel = { at: string; rain: Record<Service, number>; samples: number };

const SPLIT_HOUR = 16; // avant 16 h = midi
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay();

export function serviceOf(d: DaySummary, s: Service): { covers: number; ca: number; orders: number } {
  const range = s === "midi" ? [0, SPLIT_HOUR] : [SPLIT_HOUR, 24];
  const sum = (a?: number[]) => (a ?? []).slice(range[0], range[1]).reduce((x, y) => x + y, 0);
  return { covers: sum(d.hoursCovers), ca: sum(d.hoursCa), orders: sum(d.hours) };
}

// ---------- calendrier : jours fériés et vacances scolaires (zone B, Aix-Marseille) ----------
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
export function publicHoliday(iso: string): string | null {
  const y = Number(iso.slice(0, 4)), md = iso.slice(5);
  const fixed: Record<string, string> = { "01-01": "Jour de l'an", "05-01": "Fête du travail", "05-08": "8 mai", "07-14": "14 juillet", "08-15": "Assomption", "11-01": "Toussaint", "11-11": "11 novembre", "12-25": "Noël" };
  if (fixed[md]) return fixed[md];
  const e = easter(y);
  if (iso === shift(e, 1)) return "Lundi de Pâques";
  if (iso === shift(e, 39)) return "Ascension";
  if (iso === shift(e, 50)) return "Lundi de Pentecôte";
  return null;
}
// Vacances scolaires zone B (début = premier jour de vacances, fin = jour de reprise exclu).
const SCHOOL_B: Array<[string, string, string]> = [
  ["2026-10-17", "2026-11-02", "vacances de la Toussaint"],
  ["2026-12-19", "2027-01-04", "vacances de Noël"],
  ["2027-02-20", "2027-03-08", "vacances d'hiver"],
  ["2027-04-17", "2027-05-03", "vacances de printemps"], // à confirmer
  ["2027-05-06", "2027-05-10", "pont de l'Ascension"],
  ["2027-07-03", "2027-09-01", "vacances d'été"],
];
export const schoolHoliday = (iso: string) => SCHOOL_B.find(([a, b]) => iso >= a && iso < b)?.[2] ?? null;

// ---------- météo ----------
export const CODES: Record<number, string> = { 0: "soleil", 1: "peu nuageux", 2: "nuageux", 3: "couvert", 45: "brouillard", 48: "brouillard", 51: "bruine", 53: "bruine", 55: "bruine", 61: "pluie", 63: "pluie", 65: "forte pluie", 80: "averses", 81: "averses", 82: "fortes averses", 95: "orage" };
async function weatherWeek(): Promise<Record<string, NonNullable<DayForecast["weather"]>>> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${env.weatherLat}&longitude=${env.weatherLon}&daily=weather_code,temperature_2m_max,precipitation_sum,precipitation_probability_max&timezone=Europe%2FParis&forecast_days=8`;
  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) return {};
  const d = (await res.json()).daily;
  return Object.fromEntries((d.time as string[]).map((date, i) => [date, { label: CODES[d.weather_code[i]] ?? "variable", tmax: Math.round(d.temperature_2m_max[i]), rainMm: d.precipitation_sum[i] ?? 0, rainProb: d.precipitation_probability_max[i] ?? 0 }]));
}

// ---------- historique ----------
type Hist = Map<string, DaySummary>;
async function history(dates: string[]): Promise<Hist> {
  const sorted = [...new Set(dates)].sort();
  if (!sorted.length) return new Map();
  // Lecture par blocs contigus pour profiter du cache.
  const out: Hist = new Map();
  let i = 0;
  while (i < sorted.length) {
    const from = sorted[i];
    let to = from;
    while (i + 1 < sorted.length && sorted[i + 1] <= shift(from, 30)) to = sorted[++i];
    i++;
    for (const { day, s } of await getDays(from, to)) out.set(day, s);
  }
  // Journées avec incident : chiffres réels + incidence (ce que le service aurait fait sans l'incident).
  return applyIncidents(out);
}

const trimmedMean = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const t = s.length >= 5 ? s.slice(1, -1) : s;
  return t.reduce((a, b) => a + b, 0) / t.length;
};

export async function forecastWeek(start = shift(parisToday(), 1), days = 7): Promise<DayForecast[]> {
  const today = parisToday();
  const targets = Array.from({ length: days }, (_, i) => shift(start, i));
  // Jours nécessaires : 6 semaines avant chaque cible, J-364 et J-728, 28 jours récents et leurs équivalents N-1.
  const need: string[] = [];
  for (const t of targets) for (let k = 1; k <= 6; k++) { const d = shift(t, -7 * k); if (d < today) need.push(d); }
  for (const t of targets) need.push(shift(t, -364), shift(t, -728));
  for (let k = 1; k <= 28; k++) { const d = shift(today, -k); need.push(d, shift(d, -364)); }
  const [hist, weather, model, closedOn] = await Promise.all([history(need.filter((d) => d < today)), weatherWeek().catch(() => ({} as Record<string, NonNullable<DayForecast["weather"]>>)), kvGet<WeatherModel | null>("forecast:weather-model", null), closedChecker()]);

  const svc = (d: string | undefined, s: Service) => (d && hist.has(d) ? serviceOf(hist.get(d)!, s) : null);
  const trend = (s: Service, m: "covers" | "ca") => {
    let now = 0, before = 0;
    for (let k = 1; k <= 28; k++) { const d = shift(today, -k); now += svc(d, s)?.[m] ?? 0; before += svc(shift(d, -364), s)?.[m] ?? 0; }
    return before > 0 ? Math.max(0.6, Math.min(1.6, now / before)) : 1;
  };
  const trends = { midi: { covers: trend("midi", "covers"), ca: trend("midi", "ca") }, soir: { covers: trend("soir", "covers"), ca: trend("soir", "ca") } };

  const out: DayForecast[] = [];
  for (const t of targets) {
    const notes: string[] = [];
    const ph = publicHoliday(t), sh = schoolHoliday(t);
    const near = [-1, 1].some((n) => publicHoliday(shift(t, n)));
    if (ph) notes.push(ph);
    if (sh) notes.push(sh);
    const w = weather[t];
    const shut = closedOn(t);
    if (shut) {
      const zero = { covers: 0, ca: 0, low: 0, high: 0 };
      out.push({ date: t, closed: true, midi: zero, soir: zero, weather: w, notes: [shut.label || "fermeture"] });
      continue;
    }
    const one = (s: Service): ServiceForecast & { open: boolean } => {
      const recent = Array.from({ length: 6 }, (_, k) => svc(shift(t, -7 * (k + 1)), s)).filter((x): x is NonNullable<typeof x> => !!x);
      const openRecent = recent.filter((x) => x.orders > 0);
      const ly = [svc(shift(t, -364), s), svc(shift(t, -728), s)].filter((x): x is NonNullable<typeof x> => !!x && x.orders > 0);
      const open = openRecent.length >= Math.ceil(recent.length / 2) || (!recent.length && ly.length > 0);
      if (!open) return { open: false, covers: 0, ca: 0, low: 0, high: 0 };
      const est = (m: "covers" | "ca") => {
        const r = trimmedMean(openRecent.map((x) => x[m]));
        const l = ly.length ? ly.reduce((a, x, i) => a + x[m] * (i === 0 ? trends[s][m] : trends[s][m] * trends[s][m]), 0) / ly.length : 0;
        const wl = !ly.length ? 0 : ph || sh || near ? 0.65 : 0.4;
        const base = r ? (1 - wl) * r + wl * l : l;
        const rainy = w && (w.rainMm >= 3 || w.rainProb >= 70);
        return base * (rainy && model ? model.rain[s] : 1);
      };
      const covers = est("covers"), ca = est("ca");
      // Fourchette : dispersion récente, au moins ±8 %.
      const vals = openRecent.map((x) => x.covers);
      const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : covers;
      const sd = vals.length > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1)) : covers * 0.15;
      const spread = Math.max(0.08, Math.min(0.35, mean ? sd / mean : 0.15));
      return { open: true, covers: Math.round(covers), ca: Math.round(ca), low: Math.round(covers * (1 - spread)), high: Math.round(covers * (1 + spread)) };
    };
    const midi = one("midi"), soir = one("soir");
    if (w && (w.rainMm >= 3 || w.rainProb >= 70) && model) notes.push("pluie annoncée");
    out.push({ date: t, closed: !midi.open && !soir.open, midi, soir, weather: w, notes });
  }
  // Mémorise la prévision faite la veille de chaque jour, pour comparer ensuite prévu / réel.
  const tomorrow = shift(today, 1);
  const f = out.find((x) => x.date === tomorrow);
  if (f) await kvSet(`forecast:pred:${tomorrow}`, f).catch(() => {});
  return out;
}

/** Prévu (la veille) contre réel, sur les derniers jours. */
export async function forecastAccuracy(days = 14) {
  const today = parisToday();
  const dates = Array.from({ length: days }, (_, i) => shift(today, -(i + 1))).reverse();
  const preds = await kvGetMany<DayForecast>(dates.map((d) => `forecast:pred:${d}`));
  const rows = dates.filter((d) => preds[`forecast:pred:${d}`]);
  if (!rows.length) return [];
  const real = await history(rows);
  return rows.map((d) => {
    const p = preds[`forecast:pred:${d}`];
    const r = real.get(d);
    const actual = r ? serviceOf(r, "midi").covers + serviceOf(r, "soir").covers : 0;
    return { date: d, predicted: p.midi.covers + p.soir.covers, actual };
  });
}

/** Effet de la pluie, mesuré sur l'année écoulée (tâche de nuit). */
export async function computeWeatherModel(): Promise<WeatherModel | null> {
  const today = parisToday();
  const from = shift(today, -365), to = shift(today, -1);
  const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${env.weatherLat}&longitude=${env.weatherLon}&start_date=${from}&end_date=${to}&daily=precipitation_sum&timezone=Europe%2FParis`);
  if (!res.ok) return null;
  const d = (await res.json()).daily as { time: string[]; precipitation_sum: number[] };
  const rain = new Map(d.time.map((t, i) => [t, d.precipitation_sum[i] ?? 0]));
  const hist = await history(Array.from({ length: 365 + 42 }, (_, i) => shift(today, -(i + 1))));
  const ratios: Record<Service, { wet: number[]; dry: number[] }> = { midi: { wet: [], dry: [] }, soir: { wet: [], dry: [] } };
  for (const [day, mm] of rain) {
    const s = hist.get(day);
    if (!s || s.orders === 0) continue;
    for (const sv of ["midi", "soir"] as Service[]) {
      const base = trimmedMean(Array.from({ length: 6 }, (_, k) => hist.get(shift(day, -7 * (k + 1)))).filter((x): x is DaySummary => !!x && x.orders > 0).map((x) => serviceOf(x, sv).covers));
      if (!base) continue;
      const r = serviceOf(s, sv).covers / base;
      (mm >= 3 ? ratios[sv].wet : ratios[sv].dry).push(r);
    }
  }
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 1; };
  const factor = (sv: Service) => (ratios[sv].wet.length >= 5 ? Math.max(0.75, Math.min(1.15, median(ratios[sv].wet) / median(ratios[sv].dry))) : 1);
  const model: WeatherModel = { at: today, rain: { midi: factor("midi"), soir: factor("soir") }, samples: ratios.midi.wet.length + ratios.soir.wet.length };
  await kvSet("forecast:weather-model", model);
  return model;
}

/** Charge petit à petit l'historique Zelty des 2 dernières années (tâche de nuit), dans le temps imparti. */
export async function warmHistory(budgetMs = 200_000): Promise<{ loaded: string[]; done: boolean }> {
  const t0 = Date.now();
  const today = parisToday();
  const loaded: string[] = [];
  for (let back = 0; back < 760 && Date.now() - t0 < budgetMs; back += 30) {
    const to = shift(today, -(back + 1)), from = shift(today, -(back + 30));
    await getDays(from, to); // ne télécharge que les jours absents du cache
    loaded.push(`${from}→${to}`);
  }
  return { loaded, done: Date.now() - t0 < budgetMs };
}

export const sumSummaries = sumDays;
