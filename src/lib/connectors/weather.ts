// Météo via Open-Meteo (gratuit, sans clé).
import { env } from "../env";

export type DayWeather = { date: string; label: string; tmax: number; rain: number };

const CODES: Record<number, string> = {
  0: "soleil", 1: "peu nuageux", 2: "nuageux", 3: "couvert", 45: "brouillard", 48: "brouillard",
  51: "bruine", 53: "bruine", 55: "bruine", 61: "pluie", 63: "pluie", 65: "forte pluie",
  80: "averses", 81: "averses", 82: "fortes averses", 95: "orage",
};

export async function getForecast(days = 7): Promise<DayWeather[]> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${env.weatherLat}&longitude=${env.weatherLon}&daily=weather_code,temperature_2m_max,precipitation_probability_max&timezone=Europe%2FParis&forecast_days=${days}`;
  const res = await fetch(url, { next: { revalidate: 3600 } });
  if (!res.ok) throw new Error("Météo indisponible");
  const d = (await res.json()).daily;
  return (d.time as string[]).map((date, i) => ({
    date,
    label: CODES[d.weather_code[i] as number] ?? "variable",
    tmax: Math.round(d.temperature_2m_max[i]),
    rain: d.precipitation_probability_max[i] ?? 0,
  }));
}
