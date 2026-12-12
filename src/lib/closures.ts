// Fermetures exceptionnelles et congés (dates incluses). Servent aux projections, objectifs et prévisions.
import { kvGet, kvSet } from "./store";

export type Closure = { id: string; from: string; to: string; label: string };

// Tant que rien n'est enregistré : congés de Noël 2026 (fermeture le 19/12 au soir, réouverture le mardi 05/01/2027).
const SEED: Closure[] = [{ id: "conges-noel-2026", from: "2026-12-20", to: "2027-01-04", label: "Congés de Noël" }];
export const listClosures = async () =>
  (await kvGet<Closure[]>("closures", SEED)).map((c) => (c.id === "conges-noel-2026" && c.to === "2026-12-31" ? { ...c, to: "2027-01-04" } : c));
export const saveClosures = (c: Closure[]) => kvSet("closures", [...c].sort((a, b) => a.from.localeCompare(b.from)));

/** Renvoie une fonction « ce jour est-il fermé ? » (et pourquoi). */
export async function closedChecker(): Promise<(day: string) => Closure | null> {
  const list = await listClosures();
  return (day) => list.find((c) => day >= c.from && day <= c.to) ?? null;
}
