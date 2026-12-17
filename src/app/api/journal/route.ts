import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvSet } from "@/lib/store";
import { parisToday } from "@/lib/connectors/zelty";
import { journalNotes, readJournal, writeJournal } from "@/lib/journal";

export const maxDuration = 120;
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Journal de bord. GET ?month=AAAA-MM (défaut : mois en cours) ou ?q=texte (cherche sur 2 ans). POST { date, note } : ta note du jour.
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") ?? "").trim();
  const today = parisToday();
  const notes = await journalNotes();
  if (q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const all = await readJournal(shift(today, -731), shift(today, -1));
    const hits = all.filter((e) => { const hay = norm(`${e.text} ${notes[e.date] ?? ""}`); return words.every((w) => hay.includes(w)); }).slice(0, 60);
    return NextResponse.json({ entries: hits.map((e) => ({ ...e, userNote: notes[e.date] ?? "" })), search: q });
  }
  const month = /^\d{4}-\d{2}$/.test(u.searchParams.get("month") ?? "") ? u.searchParams.get("month")! : today.slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  let entries = await readJournal(`${month}-01`, last < today ? last : shift(today, -1));
  // Page d'hier absente (tâche du matin pas encore passée) : on l'écrit maintenant.
  if (month === today.slice(0, 7) && !entries.some((e) => e.date === shift(today, -1))) { await writeJournal([shift(today, -1)]); entries = await readJournal(`${month}-01`, shift(today, -1)); }
  return NextResponse.json({ entries: entries.map((e) => ({ ...e, userNote: notes[e.date] ?? "" })), month });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { date, note } = (await req.json().catch(() => ({}))) as { date?: string; note?: string };
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Date invalide" }, { status: 400 });
  const notes = await journalNotes();
  if (note?.trim()) notes[date] = note.trim().slice(0, 1000); else delete notes[date];
  await kvSet("journal:notes", notes);
  return NextResponse.json({ ok: true });
}
