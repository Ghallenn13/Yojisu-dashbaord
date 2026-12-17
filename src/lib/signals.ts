// Signaux faibles : ce qui change sans bruit (un plat qui décroche, un créneau qui faiblit, le ticket moyen qui glisse…),
// avec la cause probable quand le Hub en voit une. Calculés chaque matin sur les journées corrigées des incidents.
import { getDays, getCategories, categoryOfItem, parisToday, type Category, type DaySummary } from "./connectors/zelty";
import { serviceOf, publicHoliday, schoolHoliday } from "./forecast";
import { applyIncidents, listIncidents } from "./incidents";
import { listClosures } from "./closures";
import { weatherBetween } from "./weather";
import { kvGet, kvSet } from "./store";
import { notify } from "./push";

export type Signal = { id: string; text: string; cause?: string; strength: number };
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const pc = (x: number) => `${x >= 0 ? "+" : ""}${Math.round(x * 100)} %`;
type Day = { date: string; s: DaySummary };

/** Détection pure (testée) : jours récents (21 j) contre les 42 jours d'avant. */
export function detectSignals(recent: Day[], before: Day[], cats: Record<string, Category> = {}): Signal[] {
  const open = (l: Day[]) => l.filter((d) => d.s.orders > 0);
  const R = open(recent), P = open(before);
  if (R.length < 8 || P.length < 15) return [];
  const out: Signal[] = [];
  const covers = (l: Day[]) => l.reduce((a, d) => a + d.s.covers, 0) || 1;
  const sum = (l: Day[], f: (s: DaySummary) => number) => l.reduce((a, d) => a + f(d.s), 0);

  // 1. Plats : ventes pour 100 couverts, chaque semaine récente dans le même sens.
  const names = new Set([...R, ...P].flatMap((d) => Object.keys(d.s.items)));
  const weeks = [R.filter((d) => d.date > shift(R[R.length - 1].date, -7)), R.filter((d) => d.date <= shift(R[R.length - 1].date, -7) && d.date > shift(R[R.length - 1].date, -14)), R.filter((d) => d.date <= shift(R[R.length - 1].date, -14))].filter((w) => w.length);
  for (const n of names) {
    if (categoryOf(n, cats) === "boutique") continue;
    const q = (l: Day[]) => l.reduce((a, d) => a + (d.s.items[n]?.[0] ?? 0), 0);
    const perDayP = q(P) / P.length, perDayR = q(R) / R.length;
    if (Math.max(perDayP, perDayR) < 3) continue;
    const rateP = q(P) / covers(P), rateR = q(R) / covers(R);
    if (!rateP) continue;
    const ch = (rateR - rateP) / rateP;
    if (Math.abs(ch) < 0.2) continue;
    const steady = weeks.every((w) => Math.sign(q(w) / covers(w) - rateP) === Math.sign(ch));
    if (!steady) continue;
    out.push({ id: `plat:${n}:${ch > 0 ? "up" : "down"}`, strength: Math.abs(ch), text: `${n} ${ch > 0 ? "monte" : "baisse"} depuis 3 semaines : ${perDayR.toFixed(1).replace(".", ",")} par jour contre ${perDayP.toFixed(1).replace(".", ",")} avant (${pc(ch)} par client)` });
  }

  // 2. Créneaux (jour × service) qui s'écartent de la tendance générale.
  const overall = covers(R) / R.length / (covers(P) / P.length) - 1;
  for (let wd = 0; wd < 7; wd++) for (const sv of ["midi", "soir"] as const) {
    const r = R.filter((d) => new Date(d.date + "T12:00:00Z").getUTCDay() === wd), p = P.filter((d) => new Date(d.date + "T12:00:00Z").getUTCDay() === wd);
    if (r.length < 3 || p.length < 4) continue;
    const cr = r.reduce((a, d) => a + serviceOf(d.s, sv).covers, 0) / r.length, cp = p.reduce((a, d) => a + serviceOf(d.s, sv).covers, 0) / p.length;
    if (cp < 20) continue;
    const ch = cr / cp - 1;
    if (Math.abs(ch - overall) < 0.15) continue;
    out.push({ id: `creneau:${wd}:${sv}:${ch > overall ? "up" : "down"}`, strength: Math.abs(ch - overall), text: `Le ${DAYS[wd]} ${sv} ${ch > overall ? "progresse" : "décroche"} : ${Math.round(cr)} couverts en moyenne contre ${Math.round(cp)} avant (${pc(ch)}, quand l'ensemble fait ${pc(overall)})` });
  }

  // 3. Ticket moyen (14 derniers jours contre les 42 d'avant).
  const last14 = R.filter((d) => d.date > shift(R[R.length - 1].date, -14));
  const avg = (l: Day[]) => sum(l, (s) => s.ca) / (sum(l, (s) => s.orders) || 1);
  const ta = avg(last14) / avg(P) - 1;
  if (last14.length >= 6 && Math.abs(ta) >= 0.06) out.push({ id: `ticket:${ta > 0 ? "up" : "down"}`, strength: Math.abs(ta), text: `Le ticket moyen ${ta > 0 ? "monte" : "baisse"} : ${Math.round(avg(last14))} € sur 14 jours contre ${Math.round(avg(P))} € avant (${pc(ta)})` });

  // 4. Part de l'emporter.
  const share = (l: Day[]) => (sum(l, (s) => s.ca) - sum(l, (s) => s.modes?.eat_in?.[1] ?? 0)) / (sum(l, (s) => s.ca) || 1);
  const ds = share(R) - share(P);
  if (Math.abs(ds) >= 0.05) out.push({ id: `emporter:${ds > 0 ? "up" : "down"}`, strength: Math.abs(ds) * 2, text: `L'emporter ${ds > 0 ? "prend de la place" : "recule"} : ${Math.round(share(R) * 100)} % du CA contre ${Math.round(share(P) * 100)} % avant` });

  // 5. Boutique (CA par jour ouvert).
  const shop = (l: Day[]) => l.reduce((a, d) => a + Object.entries(d.s.items).filter(([n]) => categoryOf(n, cats) === "boutique").reduce((x, [, [, c]]) => x + c, 0), 0) / l.length;
  const bp = shop(P), br = shop(R);
  if (bp >= 30 && Math.abs(br / bp - 1) >= 0.25) out.push({ id: `boutique:${br > bp ? "up" : "down"}`, strength: Math.abs(br / bp - 1), text: `La boutique ${br > bp ? "vend plus" : "vend moins"} : ${Math.round(br)} € par jour contre ${Math.round(bp)} € avant (${pc(br / bp - 1)})` });

  return out.sort((a, b) => b.strength - a.strength).slice(0, 8);
}
const categoryOf = (n: string, cats: Record<string, Category>) => categoryOfItem(n, cats);

/** Causes probables sur la période récente, comparée à la précédente. */
async function probableCauses(rFrom: string, rTo: string, pFrom: string, pTo: string): Promise<string[]> {
  const causes: string[] = [];
  const range = (a: string, b: string) => { const l: string[] = []; for (let d = a; d <= b; d = shift(d, 1)) l.push(d); return l; };
  const R = range(rFrom, rTo);
  const hol = R.filter((d) => schoolHoliday(d) || publicHoliday(d)).length;
  if (hol >= 5) causes.push(`${hol} jours de vacances ou fériés dans la période`);
  const inc = (await listIncidents()).filter((i) => i.date >= rFrom && i.date <= rTo);
  if (inc.length) causes.push(`${inc.length} incident${inc.length > 1 ? "s" : ""} noté${inc.length > 1 ? "s" : ""}`);
  const cl = (await listClosures()).filter((c) => c.to >= rFrom && c.from <= rTo);
  if (cl.length) causes.push(cl.map((c) => c.label || "fermeture").join(", "));
  try {
    const w = await weatherBetween(pFrom, rTo);
    const rain = (a: string, b: string) => Object.entries(w).filter(([d, x]) => d >= a && d <= b && x.rainMm >= 2).length / Math.max(1, range(a, b).length);
    const temp = (a: string, b: string) => { const l = Object.entries(w).filter(([d]) => d >= a && d <= b).map(([, x]) => x.tmax); return l.reduce((s, t) => s + t, 0) / Math.max(1, l.length); };
    if (rain(rFrom, rTo) - rain(pFrom, pTo) >= 0.15) causes.push("plus de jours de pluie");
    if (rain(pFrom, pTo) - rain(rFrom, rTo) >= 0.15) causes.push("moins de pluie");
    const dt = temp(rFrom, rTo) - temp(pFrom, pTo);
    if (Math.abs(dt) >= 4) causes.push(dt < 0 ? `il fait plus froid (${Math.round(dt)}°)` : `il fait plus chaud (+${Math.round(dt)}°)`);
  } catch { /* météo indisponible */ }
  return causes;
}

/** Tâche du matin : calcule, garde pour le journal, envoie ce qui est nouveau (pas plus d'une fois tous les 14 jours par signal). */
export async function runSignals(): Promise<string> {
  const today = parisToday(), y = shift(today, -1);
  const rFrom = shift(y, -20), pFrom = shift(rFrom, -42), pTo = shift(rFrom, -1);
  const read = async (a: string, b: string) => { const m = new Map<string, DaySummary>(); for (let x = a; x <= b; x = shift(x, 31)) { const z = shift(x, 30) < b ? shift(x, 30) : b; for (const { day, s } of await getDays(x, z)) m.set(day, s); } return applyIncidents(m); };
  const [rec, bef, cats] = await Promise.all([read(rFrom, y), read(pFrom, pTo), getCategories().catch(() => ({} as Record<string, Category>))]);
  const closed = await listClosures();
  const keep = (m: Map<string, DaySummary>) => [...m.entries()].filter(([d]) => !closed.some((c) => d >= c.from && d <= c.to)).map(([date, s]) => ({ date, s })).sort((a, b) => a.date.localeCompare(b.date));
  const found = detectSignals(keep(rec), keep(bef), cats);
  const causes = found.length ? await probableCauses(rFrom, y, pFrom, pTo) : [];
  const withCause = found.map((s) => ({ ...s, cause: causes.length ? causes.join(", ") : undefined }));
  await kvSet(`signals:${y}`, withCause.map((s) => ({ text: s.text })));
  const sent = await kvGet<Record<string, string>>("signals:sent", {});
  const fresh = withCause.filter((s) => !sent[s.id] || sent[s.id] < shift(today, -14));
  for (const s of fresh) sent[s.id] = today;
  await kvSet("signals:sent", sent);
  if (fresh.length) await notify("signaux", fresh.length === 1 ? "Signal faible repéré" : `${fresh.length} signaux faibles`, fresh.map((s) => `• ${s.text}`).join("\n") + (causes.length ? `\nCause probable : ${causes.join(", ")}` : ""), "/journal");
  return found.length ? `${found.length} signaux (${fresh.length} nouveaux)` : "rien de notable";
}
