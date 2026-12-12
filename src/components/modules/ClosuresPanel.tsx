"use client";
import { useEffect, useState } from "react";
import { btnGold, getJson, sendJson } from "../ui";
import { useHub } from "../HubContext";

type Closure = { id: string; from: string; to: string; label: string };
const fr = (iso: string) => iso.split("-").reverse().join("/");
const input = "rounded-lg border border-line bg-transparent px-3 py-2 text-sm min-h-11";

export default function ClosuresPanel() {
  const hub = useHub();
  const [list, setList] = useState<Closure[]>([]);
  const [draft, setDraft] = useState({ from: "", to: "", label: "" });
  const [msg, setMsg] = useState("");

  useEffect(() => { getJson<{ closures: Closure[] }>("/api/closures").then((r) => setList(r.closures)).catch(() => {}); }, [hub.refreshKey.closures]);

  const save = async (next: Closure[]) => {
    try {
      const r = await sendJson<{ closures: Closure[] }>("/api/closures", "PUT", { closures: next });
      setList(r.closures); setMsg("Enregistré : les projections et prévisions en tiennent compte."); hub.refreshData();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Enregistrement impossible"); }
  };

  return (
    <section className="rounded-xl border border-line p-4 flex flex-col gap-3 lg:col-span-3">
      <h3 className="text-sm font-semibold">Fermetures et congés</h3>
      <p className="text-xs text-ink-2">Jours où le restaurant est fermé en plus des fermetures habituelles (dimanche, lundi). Les projections du mois, les objectifs et la prévision de fréquentation les excluent.</p>
      {list.length === 0 && <p className="text-xs text-muted">Aucune fermeture enregistrée.</p>}
      <ul className="flex flex-col gap-1">
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 text-sm border-b border-line pb-1.5 last:border-0">
            <span className="flex-1">{c.label || "Fermeture"} : du {fr(c.from)} au {fr(c.to)} inclus</span>
            <button className="text-xs text-muted hover:text-[var(--red)] min-h-11 px-2" onClick={() => save(list.filter((x) => x.id !== c.id))} aria-label={`Supprimer ${c.label || "la fermeture"}`}>Supprimer</button>
          </li>
        ))}
      </ul>
      <form className="flex flex-wrap gap-2 items-end" onSubmit={(e) => { e.preventDefault(); if (draft.from) { save([...list, { id: crypto.randomUUID(), ...draft, to: draft.to || draft.from }]); setDraft({ from: "", to: "", label: "" }); } }}>
        <label className="flex flex-col gap-1 text-xs text-muted">Premier jour fermé<input type="date" required value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className={input} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">Dernier jour fermé<input type="date" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className={input} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-40">Motif<input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="ex. Congés d'été" className={input} /></label>
        <button type="submit" className={btnGold}>Ajouter</button>
      </form>
      {msg && <p className="text-xs text-ink-2" role="status">{msg}</p>}
    </section>
  );
}
