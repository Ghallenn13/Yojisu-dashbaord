import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { parisToday, getBaskets } from "@/lib/connectors/zelty";
import { runSignals } from "@/lib/signals";
import { backfillJournal, readJournal, writeJournal, longDate } from "@/lib/journal";
import { weeklyVerdicts } from "@/lib/experiments";
import { addNotif } from "@/lib/push";

export const maxDuration = 300;
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Tâche de 5 h 30 (Vercel Cron) : signaux faibles, journal de la veille, verdicts du lundi, remplissage du passé. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const okCron = process.env.CRON_SECRET ? auth === `Bearer ${process.env.CRON_SECRET}` : (req.headers.get("user-agent") ?? "").includes("vercel-cron");
  if (!okCron && !(await getUser())) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const t0 = Date.now(), left = () => 285_000 - (Date.now() - t0);
  const report: Record<string, string> = {};
  const step = async (name: string, fn: () => Promise<string>) => {
    if (left() < 20_000) { report[name] = "reporté (temps)"; return; }
    try { report[name] = await fn(); } catch (e) { report[name] = "erreur : " + (e instanceof Error ? e.message : String(e)); }
  };
  const y = shift(parisToday(), -1);
  await step("signaux", runSignals);
  await step("journal", async () => {
    await writeJournal([shift(y, -1), y]); // l'avant-veille est réécrite (clôture Z tardive, incident noté après coup)
    const [e] = await readJournal(y, y);
    if (e) await addNotif("journal", `Journal du ${longDate(y)}`, e.text, "/journal");
    return "écrit";
  });
  await step("expériences", () => weeklyVerdicts());
  await step("paniers", async () => { const b = await getBaskets(shift(y, -89), y); return `${b.days} jours, ${b.orders} tickets`; });
  await step("journal (passé)", async () => { const r = await backfillJournal(Math.max(20_000, left() - 25_000)); return `${r.months} mois remplis${r.done ? ", complet" : ", suite demain"}`; });
  return NextResponse.json({ ok: true, report });
}
