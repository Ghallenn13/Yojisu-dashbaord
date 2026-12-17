// Journal de bord : une page par jour, écrite automatiquement à partir de la caisse, de la météo,
// du calendrier, des incidents et des prévisions. Raphaël peut y ajouter sa propre note.
import { getDays, parisToday, type DaySummary } from "./connectors/zelty";
import { serviceOf, publicHoliday, schoolHoliday, type DayForecast } from "./forecast";
import { listIncidents, incidentLabel } from "./incidents";
import { listClosures } from "./closures";
import { weatherBetween, type DayWeather } from "./weather";
import { kvGet, kvGetMany, kvSet } from "./store";

export type JournalEntry = {
  date: string; open: boolean;
  ca: number; covers: number; orders: number; avg: number;
  midi: { covers: number; ca: number }; soir: { covers: number; ca: number }; takeawayShare: number;
  n1?: { ca: number; covers: number }; pred?: number;
  weather?: DayWeather; holiday?: string; school?: string; closure?: string;
  incidents: string[]; notes: string[];
  top: Array<{ dish: string; qty: number }>;
  up: Array<{ dish: string; pct: number }>; down: Array<{ dish: string; pct: number }>;
  signals: string[];
  text: string; generatedAt: string;
};

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null);
const signed = (n: number) => `${n >= 0 ? "+" : ""}${n} %`;
export const longDate = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const month = (iso: string) => iso.slice(0, 7);

/** Le texte de la page, lisible tel quel par Raphaël et par le chat. */
export function journalText(e: Omit<JournalEntry, "text" | "generatedAt">): string {
  const parts: string[] = [];
  const head = longDate(e.date);
  if (!e.open) {
    parts.push(`${head[0].toUpperCase()}${head.slice(1)} · fermé${e.closure ? ` (${e.closure})` : ""}.`);
  } else {
    const vs = e.n1 ? pct(e.ca, e.n1.ca) : null;
    parts.push(`${head[0].toUpperCase()}${head.slice(1)}. CA ${eur(e.ca)}${vs !== null ? ` (${signed(vs)} vs N-1)` : ""}, ${e.covers} couverts (midi ${e.midi.covers}, soir ${e.soir.covers}), ticket moyen ${eur(e.avg)}, ${Math.round(e.takeawayShare * 100)} % à emporter.`);
    if (e.pred) parts.push(`Prévu : ${e.pred} couverts (écart ${signed(pct(e.covers, e.pred) ?? 0)}).`);
  }
  const ctx = [e.weather ? `${e.weather.label}, ${e.weather.tmin}–${e.weather.tmax}°${e.weather.rainMm >= 1 ? `, ${e.weather.rainMm} mm` : ""}` : "", e.holiday ?? "", e.school ?? ""].filter(Boolean);
  if (ctx.length) parts.push(`Contexte : ${ctx.join(" · ")}.`);
  if (e.incidents.length) parts.push(`Incident${e.incidents.length > 1 ? "s" : ""} : ${e.incidents.join(" ; ")}.`);
  if (e.notes.length) parts.push(`Calendrier : ${e.notes.join(" ; ")}.`);
  if (e.open && e.top.length) parts.push(`Meilleures ventes : ${e.top.slice(0, 3).map((t) => `${t.dish} (${t.qty})`).join(", ")}.`);
  if (e.up.length) parts.push(`En forme : ${e.up.map((x) => `${x.dish} (${signed(x.pct)})`).join(", ")}.`);
  if (e.down.length) parts.push(`En retrait : ${e.down.map((x) => `${x.dish} (${signed(x.pct)})`).join(", ")}.`);
  if (e.signals.length) parts.push(`Signaux : ${e.signals.join(" ; ")}.`);
  return parts.join(" ");
}

/** Construit les pages de plusieurs jours (une seule lecture de chaque source). */
export async function buildJournal(dates: string[]): Promise<JournalEntry[]> {
  if (!dates.length) return [];
  const sorted = [...dates].sort();
  const from = sorted[0], to = sorted[sorted.length - 1];
  const read = async (a: string, b: string) => { const m = new Map<string, DaySummary>(); for (let x = a; x <= b; x = shift(x, 31)) { const y = shift(x, 30) < b ? shift(x, 30) : b; for (const { day, s } of await getDays(x, y)) m.set(day, s); } return m; };
  const [days, ly, before, weather, incidents, closures, notes, preds, signals] = await Promise.all([
    read(from, to), read(shift(from, -364), shift(to, -364)), read(shift(from, -28), shift(from, -1)),
    weatherBetween(from, to).catch(() => ({} as Record<string, DayWeather>)),
    listIncidents(), listClosures(),
    kvGet<Array<{ date: string; text: string; category?: string; visibility: string }>>("notes:calendar", []),
    kvGetMany<DayForecast>(sorted.map((d) => `forecast:pred:${d}`)),
    kvGetMany<Array<{ text: string }>>(sorted.map((d) => `signals:${d}`)),
  ]);
  const all = new Map([...before, ...days]);
  const out: JournalEntry[] = [];
  for (const date of sorted) {
    const s = days.get(date);
    if (!s) continue;
    const open = s.orders > 0;
    const prev = [1, 2, 3, 4].map((k) => all.get(shift(date, -7 * k))).filter((x): x is DaySummary => !!x && x.orders > 0);
    const movers = open && prev.length >= 3 ? Object.entries(s.items).map(([dish, [q]]) => {
      const base = prev.reduce((a, p) => a + (p.items[dish]?.[0] ?? 0), 0) / prev.length;
      return { dish, q, base, pct: base ? Math.round(((q - base) / base) * 100) : 0 };
    }).filter((m) => m.base >= 8) : [];
    const n1 = ly.get(shift(date, -364));
    const p = preds[`forecast:pred:${date}`];
    const closure = closures.find((c) => date >= c.from && date <= c.to);
    const mid = serviceOf(s, "midi"), eve = serviceOf(s, "soir");
    const eatIn = s.modes?.eat_in?.[1] ?? 0;
    const base = {
      date, open, ca: s.ca, covers: s.covers, orders: s.orders, avg: s.orders ? Math.round((s.ca / s.orders) * 100) / 100 : 0,
      midi: { covers: mid.covers, ca: Math.round(mid.ca) }, soir: { covers: eve.covers, ca: Math.round(eve.ca) }, takeawayShare: s.ca ? (s.ca - eatIn) / s.ca : 0,
      n1: n1 && n1.orders ? { ca: n1.ca, covers: n1.covers } : undefined,
      pred: p && !p.closed ? p.midi.covers + p.soir.covers : undefined,
      weather: weather[date], holiday: publicHoliday(date) ?? undefined, school: schoolHoliday(date) ?? undefined, closure: closure?.label,
      incidents: incidents.filter((i) => i.date === date).map(incidentLabel),
      notes: notes.filter((n) => n.date.slice(0, 10) === date && n.visibility === "tous" && n.category !== "incident").map((n) => n.text),
      top: Object.entries(s.items).sort((a, b) => b[1][0] - a[1][0]).slice(0, 5).map(([dish, [qty]]) => ({ dish, qty })),
      up: movers.filter((m) => m.pct >= 40).sort((a, b) => b.pct - a.pct).slice(0, 2).map(({ dish, pct: x }) => ({ dish, pct: x })),
      down: movers.filter((m) => m.pct <= -40).sort((a, b) => a.pct - b.pct).slice(0, 2).map(({ dish, pct: x }) => ({ dish, pct: x })),
      signals: (signals[`signals:${date}`] ?? []).map((x) => x.text),
    };
    out.push({ ...base, text: journalText(base), generatedAt: new Date().toISOString() });
  }
  return out;
}

/** Écrit (ou réécrit) les pages des jours donnés. */
export async function writeJournal(dates: string[]): Promise<number> {
  const entries = await buildJournal(dates);
  const byMonth = new Map<string, JournalEntry[]>();
  for (const e of entries) byMonth.set(month(e.date), [...(byMonth.get(month(e.date)) ?? []), e]);
  for (const [m, list] of byMonth) {
    const cur = await kvGet<Record<string, JournalEntry>>(`journal:${m}`, {});
    for (const e of list) cur[e.date] = e;
    await kvSet(`journal:${m}`, cur);
  }
  return entries.length;
}

/** Remplit le passé (2 ans), mois par mois, dans le temps donné. */
export async function backfillJournal(budgetMs: number, years = 2): Promise<{ months: number; done: boolean }> {
  const t0 = Date.now();
  const today = parisToday();
  const oldest = shift(today, -365 * years);
  let months = 0;
  for (let m = month(shift(today, -1)); m >= month(oldest); ) {
    if (Date.now() - t0 > budgetMs) return { months, done: false };
    const cur = await kvGet<Record<string, JournalEntry>>(`journal:${m}`, {});
    const [y, mm] = m.split("-").map(Number);
    const first = `${m}-01`, last = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
    const want: string[] = [];
    for (let d = first < oldest ? oldest : first; d <= last && d < today; d = shift(d, 1)) if (!cur[d]) want.push(d);
    if (want.length) { await writeJournal(want); months++; }
    m = new Date(Date.UTC(y, mm - 2, 1)).toISOString().slice(0, 7);
  }
  return { months, done: true };
}

export async function readJournal(from: string, to: string): Promise<JournalEntry[]> {
  const out: JournalEntry[] = [];
  for (let m = month(from); m <= month(to); ) {
    const cur = await kvGet<Record<string, JournalEntry>>(`journal:${m}`, {});
    out.push(...Object.values(cur).filter((e) => e.date >= from && e.date <= to));
    const [y, mm] = m.split("-").map(Number);
    m = new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 7);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
export const journalNotes = () => kvGet<Record<string, string>>("journal:notes", {});
