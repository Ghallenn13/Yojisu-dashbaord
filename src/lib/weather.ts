// Météo passée, jour par jour (Open-Meteo : archive au-delà de 5 jours, prévisions « past_days » pour les derniers jours).
import { env } from "./env";
import { kvGet, kvSet } from "./store";
import { CODES } from "./forecast";

export type DayWeather = { label: string; tmax: number; tmin: number; rainMm: number };
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const todayParis = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

function parse(d: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[] }): Record<string, DayWeather> {
  return Object.fromEntries(d.time.map((t, i) => [t, { label: CODES[d.weather_code[i]] ?? "variable", tmax: Math.round(d.temperature_2m_max[i] ?? 0), tmin: Math.round(d.temperature_2m_min[i] ?? 0), rainMm: Math.round((d.precipitation_sum[i] ?? 0) * 10) / 10 }]));
}
const DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum";

/** Météo de chaque jour entre from et to (inclus). Les mois terminés sont gardés en mémoire. */
export async function weatherBetween(from: string, to: string): Promise<Record<string, DayWeather>> {
  const today = todayParis();
  const out: Record<string, DayWeather> = {};
  const recentFrom = shift(today, -6);
  // Archive, mois par mois.
  for (let m = from.slice(0, 7); m <= (to < recentFrom ? to : shift(recentFrom, -1)).slice(0, 7); ) {
    const key = `weather:hist:${m}`;
    let month = await kvGet<Record<string, DayWeather> | null>(key, null);
    if (!month) {
      const start = `${m}-01`, endOfMonth = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const end = endOfMonth < recentFrom ? endOfMonth : shift(recentFrom, -1);
      const r = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${env.weatherLat}&longitude=${env.weatherLon}&start_date=${start}&end_date=${end}&daily=${DAILY}&timezone=Europe%2FParis`);
      if (!r.ok) break;
      month = parse((await r.json()).daily);
      if (endOfMonth < recentFrom) await kvSet(key, month).catch(() => {});
    }
    Object.assign(out, month);
    const [y, mm] = m.split("-").map(Number);
    m = new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 7);
  }
  // Derniers jours.
  if (to >= recentFrom) {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${env.weatherLat}&longitude=${env.weatherLon}&daily=${DAILY}&timezone=Europe%2FParis&past_days=7&forecast_days=1`);
    if (r.ok) Object.assign(out, parse((await r.json()).daily));
  }
  return Object.fromEntries(Object.entries(out).filter(([d]) => d >= from && d <= to));
}
