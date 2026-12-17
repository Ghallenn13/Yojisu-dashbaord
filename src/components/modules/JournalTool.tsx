"use client";
// Journal de bord : une page par jour, écrite par le Hub, avec ta note.
import { useEffect, useState } from "react";
import { btnLine, getJson, input } from "../ui";

type Entry = { date: string; open: boolean; ca: number; covers: number; n1?: { ca: number }; pred?: number; weather?: { label: string; tmax: number }; incidents: string[]; text: string; userNote: string };
const monthLabel = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const addMonth = (m: string, n: number) => { const [y, mm] = m.split("-").map(Number); return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7); };
const thisMonth = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date()).slice(0, 7);

function Note({ date, initial }: { date: string; initial: string }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState("");
  const save = async () => {
    if (v === initial && !saved) return;
    await fetch("/api/journal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, note: v }) });
    setSaved("Enregistré");
    setTimeout(() => setSaved(""), 1500);
  };
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">Ta note {saved && <span className="text-[#B7E3C0]">· {saved}</span>}
      <textarea value={v} onChange={(e) => setV(e.target.value)} onBlur={save} rows={v ? 2 : 1} placeholder="ex. groupe de 20 au soir, nouveau serveur…" className="rounded-lg bg-bg border border-line-2 px-3 py-2 text-sm text-ink resize-y" />
    </label>
  );
}

export default function JournalTool() {
  const [month, setMonth] = useState(thisMonth());
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setEntries(null); setErr("");
    getJson<{ entries: Entry[] }>(search ? `/api/journal?q=${encodeURIComponent(search)}` : `/api/journal?month=${month}`).then((r) => setEntries(r.entries)).catch((e) => setErr(e instanceof Error ? e.message : "Chargement impossible"));
  }, [month, search]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!search && <>
          <button onClick={() => setMonth(addMonth(month, -1))} className={btnLine} aria-label="Mois précédent">‹</button>
          <span className="font-serif text-2xl text-gold min-w-48 text-center capitalize">{monthLabel(month)}</span>
          <button onClick={() => setMonth(addMonth(month, 1))} disabled={month >= thisMonth()} className={btnLine} aria-label="Mois suivant">›</button>
        </>}
        <form onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }} className="flex gap-2 flex-1 min-w-64 justify-end">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher sur 2 ans : pluie, incident, saint-valentin…" aria-label="Chercher dans le journal" className={input + " flex-1 max-w-md"} />
          {search ? <button type="button" onClick={() => { setSearch(""); setQ(""); }} className={btnLine}>Effacer</button> : <button type="submit" className={btnLine}>Chercher</button>}
        </form>
      </div>
      {err && <p className="text-sm text-[var(--red)]" role="alert">{err}</p>}
      {!entries ? <p className="text-xs text-muted">Chargement…</p> : entries.length === 0 ? (
        <p className="text-sm text-muted">{search ? "Rien trouvé." : "Pas encore de pages pour ce mois : le passé se remplit chaque nuit."}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((e) => {
            const vs = e.n1?.ca ? Math.round(((e.ca - e.n1.ca) / e.n1.ca) * 100) : null;
            return (
              <li key={e.date} className={`rounded-xl border p-3 flex flex-col gap-2 ${e.incidents.length ? "border-[#2c5a54]" : "border-line"} ${e.open ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {e.open && vs !== null && <span className={`rounded px-1.5 py-0.5 font-semibold ${vs >= 0 ? "bg-[#1d3324] text-[var(--green)]" : "bg-[var(--red-bg)] text-[var(--red)]"}`}>{vs >= 0 ? "+" : ""}{vs} % vs N-1</span>}
                  {e.weather && <span className="rounded bg-[#1f1e1a] px-1.5 py-0.5 text-ink-2">{e.weather.label} · {e.weather.tmax}°</span>}
                  {e.incidents.length > 0 && <span className="rounded bg-[#173230] text-[#8fd6cc] px-1.5 py-0.5">Incident</span>}
                </div>
                <p className="text-sm leading-relaxed text-ink">{e.text}</p>
                <Note date={e.date} initial={e.userNote} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
