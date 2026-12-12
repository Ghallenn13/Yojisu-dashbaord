import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { contractAlerts, closureAlert, priceAlerts, veilleAlert } from "@/lib/alerts";
import { computeWeatherModel, forecastWeek, warmHistory } from "@/lib/forecast";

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
  await step("veille", veilleAlert);
  let warmDone = false;
  await step("historique", async () => { const w = await warmHistory(Math.max(20_000, left() - 90_000)); warmDone = w.done; return `${w.loaded.length} blocs de 30 jours${w.done ? ", complet" : ", suite demain"}`; });
  if (warmDone) await step("météo", async () => { const m = await computeWeatherModel(); return m ? `pluie midi ×${m.rain.midi.toFixed(2)}, soir ×${m.rain.soir.toFixed(2)} (${m.samples} jours de pluie)` : "archive météo indisponible"; });
  else report["météo"] = "après chargement complet de l'historique";
  await step("prévision", async () => `${(await forecastWeek()).length} jours`);
  return NextResponse.json({ ok: true, report });
}
