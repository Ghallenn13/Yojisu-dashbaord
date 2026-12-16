"use client";
import { useEffect, useMemo, useState } from "react";
import { useHub } from "../HubContext";
import { btnGold, getJson, input, pill, sendJson } from "../ui";
import type { Note } from "@/app/api/notes/route";
import { NOTE_CATEGORIES, NOTE_NEUTRAL, categoryOf, frShort, type NoteCategory } from "@/lib/notes";

// Vacances scolaires zone B et jours fériés (à compléter chaque année).
const FIXED: Record<string, string> = {
  "2026-12-25": "Noël · férié", "2027-01-01": "Jour de l'an · férié",
};
const HOLIDAYS: Array<[string, string, string]> = [["2026-12-19", "2027-01-04", "Vacances de Noël"]];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function CalendarTool() {
  const hub = useHub();
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [notes, setNotes] = useState<Note[]>([]);
  const [contracts, setContracts] = useState<Array<{ name: string; end: string }>>([]);
  const [form, setForm] = useState<{ date: string; text: string; visibility: Note["visibility"]; category?: NoteCategory }>({ date: iso(new Date()), text: "", visibility: "tous" });

  const load = () => {
    getJson<{ notes: Note[] }>("/api/notes").then((d) => setNotes(d.notes)).catch(() => {});
    getJson<{ value: Array<{ name: string; end: string }> }>("/api/kv?key=contracts").then((d) => setContracts(d.value)).catch(() => {});
  };
  useEffect(load, [hub.refreshKey.calendar]);

  const days = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7; // lundi = 0
    return Array.from({ length: 42 }, (_, i) => { const d = new Date(first); d.setDate(1 - offset + i); return d; });
  }, [month]);

  async function add() {
    if (!form.text.trim()) return;
    await sendJson("/api/notes", "POST", form);
    setForm({ ...form, text: "", category: undefined });
    load();
  }
  async function remove(id: string) {
    await fetch(`/api/notes?id=${id}`, { method: "DELETE" });
    load();
  }

  const label = month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  return (
    <div className="flex flex-wrap gap-4">
      <div className="flex-[3] min-w-[520px]">
        <div className="flex items-center gap-2 mb-3">
          <button className={pill(false)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mois précédent">‹</button>
          <span className="font-serif text-xl font-semibold first-letter:uppercase min-w-40 text-center">{label}</span>
          <button className={pill(false)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Mois suivant">›</button>
          <span className="ml-auto text-xs text-muted">Lundi et dimanche grisés : fermé</span>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-[11px] text-muted mb-1.5">{["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((d) => <span key={d}>{d}</span>)}</div>
        <div className="grid grid-cols-7 gap-1.5">
          {days.map((d) => {
            const k = iso(d);
            const inMonth = d.getMonth() === month.getMonth();
            const closed = d.getDay() === 0 || d.getDay() === 1;
            const today = k === iso(new Date());
            const holiday = HOLIDAYS.find(([a, b]) => k >= a && k < b);
            const ev = [
              ...(FIXED[k] ? [{ t: FIXED[k], c: "bg-[#1c2218] text-[var(--green)]" }] : []),
              ...(holiday && k === holiday[0] ? [{ t: holiday[2], c: "bg-[#1c2218] text-[var(--green)]" }] : []),
              ...contracts.filter((c) => c.end === k).map((c) => ({ t: `Fin : ${c.name}`, c: "bg-gold-soft text-[#e6c77e]" })),
            ];
            const dayNotes = notes.filter((n) => n.date === k);
            return (
              <button
                key={k}
                onClick={() => setForm({ ...form, date: k })}
                className={`min-h-24 rounded-lg p-1.5 text-left flex flex-col gap-1 border ${today ? "border-gold" : form.date === k ? "border-line-2" : "border-line"} ${!inMonth ? "opacity-30" : closed ? "bg-[#15140f]" : holiday ? "bg-[#171c14]" : "bg-bg"}`}
              >
                <span className={`text-xs font-semibold ${today ? "text-gold" : closed ? "text-[#6f6858]" : ""}`}>{d.getDate()}</span>
                {ev.map((e, i) => <span key={i} className={`text-[10px] leading-tight rounded px-1 py-0.5 ${e.c}`}>{e.t}</span>)}
                {dayNotes.map((n) => <span key={n.id} className={`text-[10px] leading-tight rounded px-1 py-0.5 ${categoryOf(n.category)?.chip ?? NOTE_NEUTRAL}`}>{n.text} · {n.author}</span>)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3 mt-3 text-xs text-muted" aria-label="Légende">
          {NOTE_CATEGORIES.map((c) => <span key={c.id} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c.dot }} />{c.label}</span>)}
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-[#8c8574]" />Sans catégorie</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-gold" />Fin de contrat</span>
        </div>
      </div>

      <div className="flex-1 min-w-64 flex flex-col gap-3">
        <div className="text-sm font-semibold">Ajouter une note</div>
        <label className="flex flex-col gap-1 text-xs text-muted">Date · {frShort(form.date)}<input type="date" lang="fr-FR" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={input} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">Note<input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="Livraison décalée, privatisation…" className={input} /></label>
        <div className="text-xs text-muted">Catégorie (facultatif)</div>
        <div className="flex flex-wrap gap-1.5">
          {NOTE_CATEGORIES.filter((c) => c.id !== "incident").map((c) => (
            <button
              key={c.id}
              onClick={() => setForm({ ...form, category: form.category === c.id ? undefined : c.id })}
              aria-pressed={form.category === c.id}
              className={`rounded-full px-3 min-h-9 text-xs flex items-center gap-1.5 border ${form.category === c.id ? `${c.chip} border-current` : "border-line-2 text-ink-2"}`}
            >
              <span className="size-2.5 rounded-full" style={{ background: c.dot }} />{c.label}
            </button>
          ))}
        </div>
        <div className="text-xs text-muted">Visible par</div>
        <div className="flex gap-1.5">
          {(["tous", "direction", "moi"] as const).map((v) => <button key={v} onClick={() => setForm({ ...form, visibility: v })} className={pill(form.visibility === v)}>{{ tous: "Tout le monde", direction: "Direction", moi: "Moi" }[v]}</button>)}
        </div>
        <button onClick={add} className={btnGold}>Ajouter au calendrier</button>
        <div className="text-sm font-semibold mt-3">Notes du {frShort(form.date)}</div>
        {notes.filter((n) => n.date === form.date).map((n) => (
          <div key={n.id} className="flex gap-2 text-sm items-start">
            <span className="flex-1">
              {categoryOf(n.category) && <span className={`text-[10px] rounded px-1.5 py-0.5 mr-1.5 ${categoryOf(n.category)!.chip}`}>{categoryOf(n.category)!.label}</span>}
              {n.text} <span className="text-xs text-muted">· {n.author} · {n.visibility}</span>
            </span>
            {(n.author === hub.user.id || hub.user.role === "admin") && <button onClick={() => remove(n.id)} className="text-muted text-xs" aria-label="Supprimer la note">×</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
