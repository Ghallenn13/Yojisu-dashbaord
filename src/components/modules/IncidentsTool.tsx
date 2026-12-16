"use client";
// Incidents : noter ce qui a perturbé un service (pas de gaz, rupture, coupure…) pour que les prévisions en tiennent compte.
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, sendJson } from "../ui";
import { useHub } from "../HubContext";
import type { Incident, IncidentType } from "@/lib/incidents";

type Data = { incidents: Incident[]; types: Array<{ id: IncidentType; label: string }>; dishes: string[] };
const fr = (iso: string) => iso.split("-").reverse().join("/");
const parisDay = (offset = 0) => { const d = new Date(Date.now() + offset * 86400000); return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d); };
const blank = () => ({ date: parisDay(), service: "midi" as Incident["service"], type: "panne" as IncidentType, text: "", dishes: [] as string[], whole: false, lossCovers: "", lossCa: "" });

export default function IncidentsTool() {
  const hub = useHub();
  const [data, setData] = useState<Data | null>(null);
  const [f, setF] = useState(blank());
  const [dish, setDish] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const load = () => getJson<Data>("/api/incidents").then(setData).catch(() => setMsg("Chargement impossible"));
  useEffect(() => { load(); }, [hub.refreshKey.incidents]); // eslint-disable-line react-hooks/exhaustive-deps

  const addDish = (d: string) => { const v = d.trim(); if (v && !f.dishes.includes(v)) setF({ ...f, dishes: [...f.dishes, v], whole: false }); setDish(""); };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (dish.trim()) addDish(dish);
    setBusy(true); setMsg("");
    try {
      const manual = f.lossCovers !== "" || f.lossCa !== "" ? { covers: f.lossCovers === "" ? undefined : Number(f.lossCovers), ca: f.lossCa === "" ? undefined : Number(f.lossCa.replace(",", ".")) } : undefined;
      const r = await sendJson<{ incident: Incident; unknown: string[] }>("/api/incidents", "POST", { id: editId ?? undefined, date: f.date, service: f.service, type: f.type, text: f.text, dishes: f.whole ? [] : [...f.dishes, ...(dish.trim() ? [dish.trim()] : [])], manual });
      setMsg(`Incident enregistré · incidence : ${r.incident.impact?.detail ?? "à calculer"}${r.unknown.length ? ` · plat inconnu dans la caisse : ${r.unknown.join(", ")}` : ""}`);
      setF(blank()); setEditId(null); load(); hub.refreshData();
    } catch (err) { setMsg(err instanceof Error ? err.message : "Enregistrement impossible"); }
    finally { setBusy(false); }
  }
  function edit(i: Incident) {
    setEditId(i.id);
    setF({ date: i.date, service: i.service, type: i.type, text: i.text, dishes: i.dishes, whole: !i.dishes.length, lossCovers: i.manual?.covers?.toString() ?? "", lossCa: i.manual?.ca?.toString().replace(".", ",") ?? "" });
  }
  async function remove(i: Incident) {
    if (confirmDel !== i.id) { setConfirmDel(i.id); return; }
    await fetch(`/api/incidents?id=${encodeURIComponent(i.id)}`, { method: "DELETE" });
    setConfirmDel(null); load(); hub.refreshData();
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl border border-line p-3">
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">Date<input type="date" required value={f.date} max={parisDay()} onChange={(e) => setF({ ...f, date: e.target.value })} className={input} /></label>
          <label className="flex flex-col gap-1 text-xs text-muted">Service
            <select value={f.service} onChange={(e) => setF({ ...f, service: e.target.value as Incident["service"] })} className={input}><option value="midi">Midi</option><option value="soir">Soir</option><option value="jour">Toute la journée</option></select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">Type
            <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as IncidentType })} className={input}>{data?.types.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Ce qui s&apos;est passé<input required value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="ex. pas de gaz" className={input} /></label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Plats indisponibles
            <div className="flex gap-2">
              <input list="incident-dishes" value={dish} onChange={(e) => setDish(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDish(dish); } }} placeholder="ex. Yakiniku-don" disabled={f.whole} className={input + " flex-1"} />
              <button type="button" onClick={() => addDish(dish)} disabled={f.whole || !dish.trim()} className={btnLine}>Ajouter</button>
            </div>
          </label>
          <label className="flex items-center gap-2 text-sm min-h-11"><input type="checkbox" checked={f.whole} onChange={(e) => setF({ ...f, whole: e.target.checked, dishes: e.target.checked ? [] : f.dishes })} className="size-5 accent-[var(--gold)]" />Tout le service touché</label>
          <datalist id="incident-dishes">{data?.dishes.map((d) => <option key={d} value={d} />)}</datalist>
        </div>
        {f.dishes.length > 0 && (
          <div className="flex flex-wrap gap-2">{f.dishes.map((d) => (
            <span key={d} className="flex items-center gap-1 rounded-full bg-[#173230] text-[#8fd6cc] pl-3 pr-1 text-sm">{d}<button type="button" onClick={() => setF({ ...f, dishes: f.dishes.filter((x) => x !== d) })} aria-label={`Retirer ${d}`} className="min-h-9 px-2">×</button></span>
          ))}</div>
        )}
        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Tu connais la perte ? (sinon le Hub l&apos;estime)</summary>
          <div className="flex flex-wrap gap-3 mt-2">
            <label className="flex flex-col gap-1">Couverts perdus<input inputMode="numeric" value={f.lossCovers} onChange={(e) => setF({ ...f, lossCovers: e.target.value })} className={input + " w-28"} /></label>
            <label className="flex flex-col gap-1">CA perdu (€ TTC)<input inputMode="decimal" value={f.lossCa} onChange={(e) => setF({ ...f, lossCa: e.target.value })} className={input + " w-28"} /></label>
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={btnGold}>{busy ? "Calcul de l'incidence…" : editId ? "Mettre à jour" : "Noter l'incident"}</button>
          {editId && <button type="button" onClick={() => { setEditId(null); setF(blank()); }} className={btnLine}>Annuler</button>}
          {msg && <span className="text-xs text-ink-2" role="status">{msg}</span>}
        </div>
      </form>

      {!data ? <p className="text-xs text-muted">Chargement…</p> : data.incidents.length === 0 ? (
        <p className="text-xs text-muted">Aucun incident noté. Tu peux aussi le dire au chat : « hier midi pas de gaz, pas de yakiniku don ».</p>
      ) : (
        <ul className="flex flex-col">
          {data.incidents.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 py-2 border-t border-line text-sm">
              <span className="font-medium min-w-36">{fr(i.date)} · {i.service === "jour" ? "journée" : i.service}</span>
              <span className="flex-1 min-w-56">{i.text}{i.dishes.length ? <span className="text-muted"> · indisponible : {i.dishes.join(", ")}</span> : null}
                <span className="block text-xs text-[#8fd6cc]">Incidence : {i.impact?.detail ?? "à calculer"}</span></span>
              <button onClick={() => edit(i)} className={btnLine}>Modifier</button>
              <button onClick={() => remove(i)} className="text-xs text-muted hover:text-[var(--red)] min-h-11 px-2">{confirmDel === i.id ? "Confirmer" : "Supprimer"}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
