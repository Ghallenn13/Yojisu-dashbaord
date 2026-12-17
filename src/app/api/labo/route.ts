import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { menuEngineering, pairsAnalysis, simulateDish, type Experiment } from "@/lib/labo";
import { listExperiments, saveExperiments, verdictFor } from "@/lib/experiments";
import { matchDishes } from "@/lib/incidentsStore";
import { dishStats } from "@/lib/fichesData";

export const maxDuration = 300;

// Labo. GET ?tool=menu&cat=plats&days=30 | pairs&days=60 | dishes | experiments.  POST { tool: "simulate", … } | { tool: "experiment", … } | { tool: "verdict", id } | { tool: "delete-experiment", id }
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  try {
    switch (q.get("tool")) {
      case "menu": return NextResponse.json(await menuEngineering(q.get("cat") ?? "plats", Number(q.get("days")) || 30));
      case "pairs": return NextResponse.json(await pairsAnalysis(Number(q.get("days")) || 60));
      case "dishes": return NextResponse.json({ dishes: (await dishStats(60)).list.map((d) => ({ dish: d.dish, category: d.category, price: d.avgPrice, qty: d.qty })) });
      case "experiments": return NextResponse.json({ experiments: await listExperiments() });
      default: return NextResponse.json({ error: "Outil inconnu" }, { status: 400 });
    }
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Calcul impossible" }, { status: 500 }); }
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (b.tool === "simulate") return NextResponse.json(await simulateDish({ dish: String(b.dish), newPrice: b.newPrice === undefined ? undefined : Number(b.newPrice), remove: !!b.remove, elasticity: b.elasticity === undefined ? undefined : Number(b.elasticity), substitution: b.substitution === undefined ? undefined : Number(b.substitution) }));
    if (b.tool === "experiment") {
      if (!b.title || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.start))) return NextResponse.json({ error: "Titre et date de début requis" }, { status: 400 });
      const { found } = await matchDishes(((b.dishes as string[]) ?? []).map(String));
      const list = await listExperiments();
      const prev = b.id ? list.find((e) => e.id === b.id) : undefined;
      const exp: Experiment = { id: prev?.id ?? crypto.randomUUID(), title: String(b.title).slice(0, 120), kind: (["prix", "plat", "formule", "promo", "communication", "autre"].includes(String(b.kind)) ? b.kind : "autre") as Experiment["kind"], start: String(b.start), end: b.end && /^\d{4}-\d{2}-\d{2}$/.test(String(b.end)) ? String(b.end) : undefined, dishes: found, note: b.note ? String(b.note).slice(0, 500) : undefined, createdAt: prev?.createdAt ?? new Date().toISOString(), verdicts: prev?.verdicts ?? [] };
      await saveExperiments([...list.filter((e) => e.id !== exp.id), exp]);
      return NextResponse.json({ ok: true, experiment: exp });
    }
    if (b.tool === "verdict") return NextResponse.json({ experiment: await verdictFor(String(b.id)) });
    if (b.tool === "delete-experiment") { await saveExperiments((await listExperiments()).filter((e) => e.id !== b.id)); return NextResponse.json({ ok: true }); }
    return NextResponse.json({ error: "Outil inconnu" }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Calcul impossible" }, { status: 500 }); }
}
