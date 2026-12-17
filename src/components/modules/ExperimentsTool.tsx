"use client";
// Carnet d'expériences : on déclare un changement, le Hub mesure son effet contre ce qui se serait passé sans lui.
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, sendJson } from "../ui";
import type { Experiment, Verdict } from "@/lib/labo";

const KINDS = [["prix", "Changement de prix"], ["plat", "Nouveau plat / plat du moment"], ["formule", "Nouvelle formule"], ["promo", "Promotion / happy hour"], ["communication", "Communication (TikTok, affiche…)"], ["autre", "Autre"]] as const;
const LEVEL: Record<Verdict["level"], [string, string]> = {
  insuffisant: ["Pas assez de données", "bg-[#1f1e1a] text-ink-2"],
  "pas-net": ["Pas d'effet net", "bg-[#2a2416] text-[#F3E3B5]"],
  probable: ["Effet probable", "bg-[#1d2a20] text-[#B7E3C0]"],
  fort: ["Effet net", "bg-[#1d3324] text-[var(--green)]"],
};
const fr = (iso: string) => iso.split("-").reverse().join("/");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

export default function ExperimentsTool() {
  const [list, setList] = useState<Experiment[] | null>(null);
  const [dishes, setDishes] = useState<string[]>([]);
  const [f, setF] = useState({ title: "", kind: "prix", start: today(), end: "", dishes: [] as string[], note: "" });
  const [dish, setDish] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const load = () => getJson<{ experiments: Experiment[] }>("/api/labo?tool=experiments").then((r) => setList(r.experiments)).catch(() => setMsg("Chargement impossible"));
  useEffect(() => { load(); getJson<{ dishes: Array<{ dish: string }> }>("/api/labo?tool=dishes").then((r) => setDishes(r.dishes.map((d) => d.dish))).catch(() => {}); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy("new"); setMsg("");
    try {
      await sendJson("/api/labo", "POST", { tool: "experiment", ...f, dishes: [...f.dishes, ...(dish.trim() ? [dish.trim()] : [])] });
      setF({ title: "", kind: "prix", start: today(), end: "", dishes: [], note: "" }); setDish(""); load();
      setMsg("Expérience enregistrée : verdict chaque lundi matin, ou à la demande.");
    } catch (x) { setMsg(x instanceof Error ? x.message : "Enregistrement impossible"); }
    finally { setBusy(null); }
  }
  async function verdict(id: string) {
    setBusy(id); setMsg("");
    try { await sendJson("/api/labo", "POST", { tool: "verdict", id }); load(); setOpen(id); }
    catch (x) { setMsg(x instanceof Error ? x.message : "Calcul impossible"); }
    finally { setBusy(null); }
  }
  async function remove(id: string) {
    if (confirmDel !== id) { setConfirmDel(id); return; }
    await sendJson("/api/labo", "POST", { tool: "delete-experiment", id }); setConfirmDel(null); load();
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={create} className="flex flex-col gap-3 rounded-xl border border-line p-3">
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-64">Ce que tu changes<input required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="ex. Ramen à 16,50 €" className={input} /></label>
          <label className="flex flex-col gap-1 text-xs text-muted">Type<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className={input}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="flex flex-col gap-1 text-xs text-muted">À partir du<input type="date" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className={input} /></label>
          <label className="flex flex-col gap-1 text-xs text-muted">Jusqu&apos;au (facultatif)<input type="date" value={f.end} min={f.start} onChange={(e) => setF({ ...f, end: e.target.value })} className={input} /></label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Plat(s) concerné(s), facultatif
            <div className="flex gap-2">
              <input list="exp-dishes" value={dish} onChange={(e) => setDish(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && dish.trim()) { e.preventDefault(); setF({ ...f, dishes: [...f.dishes, dish.trim()] }); setDish(""); } }} className={input + " flex-1"} />
              <button type="button" disabled={!dish.trim()} onClick={() => { setF({ ...f, dishes: [...f.dishes, dish.trim()] }); setDish(""); }} className={btnLine}>Ajouter</button>
            </div>
            <datalist id="exp-dishes">{dishes.map((d) => <option key={d} value={d} />)}</datalist>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Note (facultatif)<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={input} /></label>
          <button type="submit" disabled={busy === "new"} className={btnGold}>Lancer l&apos;expérience</button>
        </div>
        {f.dishes.length > 0 && <div className="flex flex-wrap gap-2">{f.dishes.map((d) => <span key={d} className="flex items-center gap-1 rounded-full bg-[#2a2416] text-[#F3E3B5] pl-3 pr-1 text-sm">{d}<button type="button" onClick={() => setF({ ...f, dishes: f.dishes.filter((x) => x !== d) })} aria-label={`Retirer ${d}`} className="min-h-9 px-2">×</button></span>)}</div>}
        {msg && <p className="text-xs text-ink-2" role="status">{msg}</p>}
      </form>

      {!list ? <p className="text-xs text-muted">Chargement…</p> : list.length === 0 ? <p className="text-sm text-muted">Aucune expérience. Tu peux aussi demander au chat : « lance une expérience : ramen à 16,50 € à partir de lundi ».</p> : (
        <ul className="flex flex-col gap-2">
          {list.map((x) => {
            const v = x.verdicts?.[0];
            return (
              <li key={x.id} className="rounded-xl border border-line p-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold flex-1 min-w-48">{x.title}</span>
                  <span className="text-xs text-muted">depuis le {fr(x.start)}{x.end ? ` jusqu'au ${fr(x.end)}` : ""}{x.dishes.length ? ` · ${x.dishes.join(", ")}` : ""}</span>
                  {v && <span className={`rounded-full px-2.5 py-0.5 text-xs ${LEVEL[v.level][1]}`}>{LEVEL[v.level][0]}</span>}
                </div>
                {v ? <p className="text-sm text-ink">{v.summary}</p> : <p className="text-sm text-muted">Pas encore de verdict : le premier arrive lundi matin, ou demande-le maintenant.</p>}
                {v && v.warnings.length > 0 && <p className="text-xs text-[#E6C77E]">À noter : {v.warnings.join(" ; ")}</p>}
                {open === x.id && v && (
                  <table className="text-sm w-full max-w-xl">
                    <thead><tr className="text-xs text-muted"><th scope="col" className="text-left font-normal">Mesure</th><th scope="col" className="text-right font-normal">Réel</th><th scope="col" className="text-right font-normal">Attendu sans le changement</th><th scope="col" className="text-right font-normal">Écart</th></tr></thead>
                    <tbody>{v.measures.map((m) => <tr key={m.label} className="border-t border-line"><th scope="row" className="text-left font-normal py-1">{m.label}</th><td className="text-right">{Math.round(m.actual).toLocaleString("fr-FR")}{m.unit ? ` ${m.unit}` : ""}</td><td className="text-right text-muted">{Math.round(m.baseline).toLocaleString("fr-FR")}{m.unit ? ` ${m.unit}` : ""}</td><td className={`text-right ${m.effect >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{m.effect >= 0 ? "+" : ""}{m.effect.toFixed(1).replace(".", ",")} %</td></tr>)}</tbody>
                  </table>
                )}
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => verdict(x.id)} disabled={!!busy} className={btnLine}>{busy === x.id ? "Calcul…" : "Verdict maintenant"}</button>
                  {v && <button onClick={() => setOpen(open === x.id ? null : x.id)} className={btnLine}>{open === x.id ? "Masquer le détail" : "Voir le détail"}</button>}
                  <button onClick={() => remove(x.id)} className="text-xs text-muted hover:text-[var(--red)] min-h-11 px-2">{confirmDel === x.id ? "Confirmer la suppression" : "Supprimer"}</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
