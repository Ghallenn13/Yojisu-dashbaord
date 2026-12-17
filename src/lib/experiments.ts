// Carnet d'expériences : stockage + verdict hebdomadaire (lundi matin) ou à la demande.
import { kvGet, kvSet } from "./store";
import { measureExperiment, type Experiment } from "./labo";
import { notify } from "./push";
import { parisToday } from "./connectors/zelty";

export const listExperiments = () => kvGet<Experiment[]>("experiments", []);
export const saveExperiments = (l: Experiment[]) => kvSet("experiments", [...l].sort((a, b) => b.start.localeCompare(a.start)));

export async function verdictFor(id: string): Promise<Experiment> {
  const list = await listExperiments();
  const exp = list.find((e) => e.id === id);
  if (!exp) throw new Error("Expérience introuvable");
  const v = await measureExperiment(exp);
  exp.verdicts = [v, ...(exp.verdicts ?? [])].slice(0, 20);
  await saveExperiments(list);
  return exp;
}

/** Lundi matin : un verdict pour chaque expérience en cours (ou terminée depuis moins de 7 jours). */
export async function weeklyVerdicts(force = false): Promise<string> {
  const today = parisToday();
  if (new Date(today + "T12:00:00Z").getUTCDay() !== 1 && !force) return "pas lundi";
  const list = await listExperiments();
  const active = list.filter((e) => e.start < today && (!e.end || e.end >= new Date(Date.parse(today) - 7 * 864e5).toISOString().slice(0, 10)));
  for (const e of active) {
    try {
      const v = await measureExperiment(e);
      e.verdicts = [v, ...(e.verdicts ?? [])].slice(0, 20);
      await notify("experiences", `Expérience : ${e.title}`, v.summary + (v.warnings.length ? `\nÀ noter : ${v.warnings.join(" ; ")}` : ""), "/experiences");
    } catch { /* données indisponibles : prochain lundi */ }
  }
  await saveExperiments(list);
  return `${active.length} verdict${active.length > 1 ? "s" : ""}`;
}
