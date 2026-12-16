import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet, kvSet } from "@/lib/store";
import { NOTE_CATEGORIES, type NoteCategory } from "@/lib/notes";

export type Note = { id: string; date: string; text: string; visibility: "tous" | "direction" | "moi"; author: string; category?: NoteCategory; incidentId?: string };

// Notes du calendrier, filtrées selon qui peut les voir.
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const notes = await kvGet<Note[]>("notes:calendar", []);
  const visible = notes.filter((n) => n.visibility === "tous" || (n.visibility === "direction" && user.role !== "comptable") || n.author === user.id);
  return NextResponse.json({ notes: visible });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { date, text, visibility, category } = (await req.json()) as Partial<Note>;
  if (!date || !text) return NextResponse.json({ error: "Date et texte requis" }, { status: 400 });
  const notes = await kvGet<Note[]>("notes:calendar", []);
  const cat = NOTE_CATEGORIES.some((c) => c.id === category) ? category : undefined;
  notes.push({ id: crypto.randomUUID(), date, text: text.slice(0, 300), visibility: visibility ?? "tous", author: user.id, ...(cat ? { category: cat } : {}) });
  await kvSet("notes:calendar", notes);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  const notes = await kvGet<Note[]>("notes:calendar", []);
  const note = notes.find((n) => n.id === id);
  if (!note) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  if (note.author !== user.id && user.role !== "admin") return NextResponse.json({ error: "Seul l'auteur peut supprimer" }, { status: 403 });
  await kvSet("notes:calendar", notes.filter((n) => n.id !== id));
  // Une note « Incident » supprimée du calendrier supprime l'incident (et son effet sur les prévisions).
  if (note.incidentId) { const { deleteIncident } = await import("@/lib/incidentsStore"); await deleteIncident(note.incidentId); }
  return NextResponse.json({ ok: true });
}
