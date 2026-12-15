import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { contractAlerts, closureAlert, priceAlerts, weeklyAlert } from "@/lib/alerts";
import { computeWeatherModel, forecastWeek, warmHistory } from "@/lib/forecast";
import { predictDays } from "@/lib/predict";
import { auditDays, getCatalog, getDays, parisToday } from "@/lib/connectors/zelty";

export const maxDuration = 300;

/** Tâche du matin (Vercel Cron, 1 fois par jour) : historique, modèle météo, prévision, alertes. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const okCron = process.env.CRON_SECRET ? auth === `Bearer ${process.env.CRON_SECRET}` : (req.headers.get("user-agent") ?? "").includes("vercel-cron");
  if (!okCron && !(await getUser())) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });

  const t0 = Date.now();
  const left = () => 280_000 - (Date.now() - t0);
  const report: Record<string, string> = {};
  const step = async (name: string, fn: () => Promise<string>) => {
    if (left() < 15_000) { report[name] = "reporté (temps)"; return; }
    try { report[name] = await fn(); } catch (e) { report[name] = "erreur : " + (e instanceof Error ? e.message : String(e)); }
  };
  // Alertes d'abord (rapides), puis le travail lourd.
  await step("caisse", closureAlert);
  await step("contrats", contractAlerts);
  await step("prix", priceAlerts);
  await step("bilan", weeklyAlert);
  // Chiffres justes : les journées gardées sont recomparées aux clôtures Z.
  await step("contrôle Z", async () => { const a = await auditDays(120); return `${a.checked} jours vérifiés${a.fixed.length ? `, ${a.fixed.length} corrigés (${a.fixed.join(", ")})` : ", tout est juste"}`; });
  // Préparé d'avance pour un affichage immédiat : mois en cours, mois précédent, mêmes périodes N-1, catalogue.
  await step("préchargement", async () => {
    const t = parisToday(), d = new Date(t + "T12:00:00Z");
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    const ly = (x: string) => { const y = new Date(x + "T12:00:00Z"); y.setUTCDate(y.getUTCDate() - 364); return y.toISOString().slice(0, 10); };
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const yest = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
    await getDays(first, yest);
    await getDays(ly(first), ly(end));
    await getCatalog();
    return `du ${first} à hier + N-1`;
  });
  let warmDone = false;
  await step("historique", async () => { const w = await warmHistory(Math.max(20_000, left() - 90_000)); warmDone = w.done; return `${w.loaded.length} blocs de 30 jours${w.done ? ", complet" : ", suite demain"}`; });
  if (warmDone) await step("météo", async () => { const m = await computeWeatherModel(); return m ? `pluie midi ×${m.rain.midi.toFixed(2)}, soir ×${m.rain.soir.toFixed(2)} (${m.samples} jours de pluie)` : "archive météo indisponible"; });
  else report["météo"] = "après chargement complet de l'historique";
  await step("prévision", async () => `${(await forecastWeek()).length} jours`);
  await step("prévisions multiples", async () => { const p = await predictDays(); return `${p.filter((d) => !d.closed).length} jours ouverts prévus, demain mémorisé`; });
  return NextResponse.json({ ok: true, report });
}
