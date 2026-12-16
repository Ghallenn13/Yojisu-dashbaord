// Incidents (pas de gaz, rupture, coupure, équipe réduite…) : on garde les vrais chiffres de la journée,
// on mesure l'incidence (ce que le service aurait fait sans l'incident) et on en tient compte dans les prévisions.
import { getDays, parisToday, type DaySummary } from "./connectors/zelty";
import { kvGet, kvSet } from "./store";

export type IncidentType = "panne" | "rupture" | "equipe" | "meteo" | "exterieur" | "autre";
export const INCIDENT_TYPES: Array<{ id: IncidentType; label: string }> = [
  { id: "panne", label: "Panne" }, { id: "rupture", label: "Rupture de produit" }, { id: "equipe", label: "Équipe réduite" },
  { id: "meteo", label: "Météo extrême" }, { id: "exterieur", label: "Événement extérieur" }, { id: "autre", label: "Autre" },
];
export type Service = "midi" | "soir" | "jour";
export type Impact = { covers: number; ca: number; items: Record<string, number>; detail: string; final: boolean; at: string };
export type Incident = {
  id: string; date: string; service: Service; type: IncidentType; text: string;
  dishes: string[]; // plats indisponibles (noms Zelty) ; vide = incident sur tout le service
  manual?: { covers?: number; ca?: number }; // perte estimée par Raphaël, prioritaire sur le calcul
  impact?: Impact; noteId?: string; createdAt: string; author: string;
};

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const trimmedMean = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const t = s.length >= 5 ? s.slice(1, -1) : s; return t.reduce((a, b) => a + b, 0) / t.length; };
const r2 = (n: number) => Math.round(n * 100) / 100;
const HOURS: Record<"midi" | "soir", number[]> = { midi: [11, 12, 13, 14, 15], soir: [16, 17, 18, 19, 20, 21, 22, 23] };
const svc = (d: DaySummary, s: Service, k: "hoursCovers" | "hoursCa") => (s === "jour" ? [...HOURS.midi, ...HOURS.soir] : HOURS[s]).reduce((a, h) => a + (d[k]?.[h] ?? 0), 0);

export const listIncidents = () => kvGet<Incident[]>("incidents", []);
export const saveIncidents = (l: Incident[]) => kvSet("incidents", [...l].sort((a, b) => b.date.localeCompare(a.date)));

/**
 * Incidence d'un incident, mesurée sur les mêmes jours de la semaine des 6 semaines précédentes :
 * - plats indisponibles : ventes habituelles du plat ce jour-là moins ses ventes réelles (les autres plats restent tels quels) ;
 * - tout le service : couverts et CA habituels du service moins le réel.
 * Une perte saisie à la main remplace le calcul.
 */
export async function computeImpact(inc: Incident, others: Incident[] = []): Promise<Impact> {
  const same = Array.from({ length: 6 }, (_, k) => shift(inc.date, -7 * (k + 1)));
  const [hist, [{ s: day }]] = await Promise.all([getDays(same[same.length - 1], same[0]), getDays(inc.date, inc.date)]);
  const usable = hist.filter(({ day: d, s }) => same.includes(d) && s.orders > 0);
  const final = inc.date < parisToday();
  const items: Record<string, number> = {};
  let covers = 0, ca = 0;
  const parts: string[] = [];
  if (inc.dishes.length) {
    for (const dish of inc.dishes) {
      const ok = usable.filter(({ day: d }) => !others.some((o) => o.id !== inc.id && o.date === d && o.dishes.includes(dish)));
      const expQty = trimmedMean(ok.map(({ s }) => s.items[dish]?.[0] ?? 0));
      const price = (() => { const q = ok.reduce((a, { s }) => a + (s.items[dish]?.[0] ?? 0), 0); const c = ok.reduce((a, { s }) => a + (s.items[dish]?.[1] ?? 0), 0); return q ? c / q : 0; })();
      const lost = Math.max(0, Math.round(expQty - (day.items[dish]?.[0] ?? 0)));
      if (lost > 0) { items[dish] = lost; ca += lost * price; parts.push(`−${lost} ${dish}`); }
    }
  } else {
    const expCovers = trimmedMean(usable.map(({ s }) => svc(s, inc.service, "hoursCovers")));
    const expCa = trimmedMean(usable.map(({ s }) => svc(s, inc.service, "hoursCa")));
    covers = Math.max(0, Math.round(expCovers - svc(day, inc.service, "hoursCovers")));
    ca = Math.max(0, expCa - svc(day, inc.service, "hoursCa"));
    if (covers) parts.push(`−${covers} couverts`);
  }
  if (inc.manual?.covers !== undefined) covers = Math.max(0, Math.round(inc.manual.covers));
  if (inc.manual?.ca !== undefined) ca = Math.max(0, inc.manual.ca);
  if (inc.manual) parts.splice(0, parts.length, ...(inc.manual.covers !== undefined ? [`−${covers} couverts`] : parts));
  ca = r2(ca);
  const detail = parts.length || ca ? `${parts.join(", ")}${ca ? `${parts.length ? ", " : ""}environ −${Math.round(ca).toLocaleString("fr-FR")} €` : ""}${inc.manual ? " (estimé à la main)" : ""}` : "pas d'écart mesurable";
  return { covers, ca, items, detail: final ? detail : `${detail} (provisoire, service pas terminé)`, final, at: new Date().toISOString() };
}

/** Incidents avec leur incidence à jour (recalculée tant que la journée n'était pas terminée). */
export async function incidentsWithImpact(): Promise<Incident[]> {
  const list = await listIncidents();
  let changed = false;
  for (const inc of list) {
    if (!inc.impact || !inc.impact.final) {
      try { inc.impact = await computeImpact(inc, list); changed = true; } catch { /* caisse indisponible : on réessaiera */ }
    }
  }
  if (changed) await saveIncidents(list);
  return list;
}

/**
 * Journées corrigées de leurs incidents, pour les prévisions : chiffres réels + incidence
 * (couverts et CA ajoutés à l'heure de pointe du service, quantités des plats indisponibles rajoutées).
 */
export async function applyIncidents(days: Map<string, DaySummary>): Promise<Map<string, DaySummary>> {
  const list = (await listIncidents()).filter((i) => i.impact && days.has(i.date));
  if (!list.length) return days;
  const out = new Map(days);
  for (const inc of list) {
    const d = adjustDay(out.get(inc.date)!, inc.impact!, inc.service);
    out.set(inc.date, d);
  }
  return out;
}

/** Une journée + l'incidence d'un incident (pur, testé). */
export function adjustDay(day: DaySummary, imp: Pick<Impact, "covers" | "ca" | "items">, service: Service): DaySummary {
  const d = structuredClone(day);
  const peak = service === "soir" ? 20 : 12;
  d.covers += imp.covers; d.ca = r2(d.ca + imp.ca);
  d.hoursCovers = [...(d.hoursCovers ?? Array(24).fill(0))]; d.hoursCovers[peak] = (d.hoursCovers[peak] ?? 0) + imp.covers;
  d.hoursCa = [...(d.hoursCa ?? Array(24).fill(0))]; d.hoursCa[peak] = r2((d.hoursCa[peak] ?? 0) + imp.ca);
  const totalQty = Object.values(imp.items).reduce((a, b) => a + b, 0);
  for (const [dish, q] of Object.entries(imp.items)) {
    const [pq, pc] = d.items[dish] ?? [0, 0];
    const unit = pq ? pc / pq : imp.ca / Math.max(1, totalQty);
    d.items = { ...d.items, [dish]: [pq + q, r2(pc + q * unit)] };
  }
  return d;
}

/** Incidents d'une liste de dates, pour les afficher à côté des chiffres. */
export async function incidentsOn(dates: string[]): Promise<Map<string, Incident[]>> {
  const m = new Map<string, Incident[]>();
  for (const i of await listIncidents()) if (dates.includes(i.date)) m.set(i.date, [...(m.get(i.date) ?? []), i]);
  return m;
}
export const incidentLabel = (i: Incident) => `${i.service === "jour" ? "journée" : i.service} : ${i.text}${i.impact ? ` (${i.impact.detail})` : ""}`;
