import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { incidentsWithImpact, INCIDENT_TYPES, type Incident } from "@/lib/incidents";
import { deleteIncident, matchDishes, upsertIncident } from "@/lib/incidentsStore";
import { dishStats } from "@/lib/fichesData";

export const maxDuration = 120;

// Incidents : liste (avec incidence), création / modification, suppression (?id=).
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const [incidents, stats] = await Promise.all([incidentsWithImpact(), dishStats(60).catch(() => ({ list: [] as Array<{ dish: string }> }))]);
  return NextResponse.json({ incidents, types: INCIDENT_TYPES, dishes: stats.list.map((d) => d.dish) });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (user.role === "comptable") return NextResponse.json({ error: "Non autorisé" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Partial<Incident>;
  if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !b.text?.trim()) return NextResponse.json({ error: "Date et description requises" }, { status: 400 });
  const { found, unknown } = await matchDishes(b.dishes ?? []);
  const inc = await upsertIncident({ ...b, date: b.date, text: b.text, dishes: found }, user.id);
  return NextResponse.json({ ok: true, incident: inc, unknown });
}

export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Identifiant manquant" }, { status: 400 });
  await deleteIncident(id);
  return NextResponse.json({ ok: true });
}
