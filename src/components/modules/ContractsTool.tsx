"use client";
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, sendJson } from "../ui";

type Contract = { id: string; name: string; end: string; notice: string; amount: string; status: string; notes: string };
const STATUS = ["actif", "à résilier", "litige", "à étudier", "à conserver"];

export default function ContractsTool() {
  const [list, setList] = useState<Contract[]>([]);
  const [edit, setEdit] = useState<Contract | null>(null);

  useEffect(() => { getJson<{ value: Contract[] }>("/api/kv?key=contracts").then((d) => setList(d.value)).catch(() => {}); }, []);
  const save = async (next: Contract[]) => { setList(next); await sendJson("/api/kv", "PUT", { key: "contracts", value: next }); };
  const sorted = [...list].sort((a, b) => (a.end || "9999").localeCompare(b.end || "9999"));
  const soon = (end: string) => end && (new Date(end).getTime() - Date.now()) / 86400000 < 90;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-between items-center">
        <span className="text-xs text-muted">Échéances triées par date · alerte à 90 jours</span>
        <button className={btnGold} onClick={() => setEdit({ id: crypto.randomUUID(), name: "", end: "", notice: "", amount: "", status: "actif", notes: "" })}>+ Ajouter un contrat</button>
      </div>
      {edit && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 rounded-xl border border-line p-4">
          <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Nom (ex. JDC · location TPE)" aria-label="Nom" className={input} />
          <label className="flex flex-col gap-1 text-xs text-muted">Fin d&apos;engagement<input type="date" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} className={input} /></label>
          <input value={edit.notice} onChange={(e) => setEdit({ ...edit, notice: e.target.value })} placeholder="Préavis (ex. 3 mois)" aria-label="Préavis" className={input} />
          <input value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} placeholder="Montant (ex. 85,56 € TTC/mois)" aria-label="Montant" className={input} />
          <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })} aria-label="Statut" className={input}>{STATUS.map((s) => <option key={s}>{s}</option>)}</select>
          <input value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} placeholder="Notes" aria-label="Notes" className={input} />
          <div className="flex gap-2 md:col-span-3">
            <button className={btnGold} disabled={!edit.name} onClick={async () => { await save(list.some((c) => c.id === edit.id) ? list.map((c) => (c.id === edit.id ? edit : c)) : [...list, edit]); setEdit(null); }}>Enregistrer</button>
            <button className={btnLine} onClick={() => setEdit(null)}>Annuler</button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {sorted.map((c) => (
          <article key={c.id} className="rounded-xl border border-line bg-bg p-4 flex flex-col gap-2">
            <div className="flex justify-between gap-2"><h3 className="font-semibold">{c.name}</h3><span className={`text-[11px] rounded px-2 py-0.5 ${c.status === "à résilier" ? "bg-[var(--red-bg)] text-[var(--red)]" : c.status === "litige" ? "bg-gold-soft text-[#e6c77e]" : "bg-line text-ink-2"}`}>{c.status}</span></div>
            <div className="text-sm text-ink-2 leading-relaxed">{c.end ? `Fin : ${new Date(c.end).toLocaleDateString("fr-FR")}` : "Sans date de fin"}{c.notice ? ` · préavis ${c.notice}` : ""}<br />{c.amount}{c.notes ? <><br />{c.notes}</> : null}</div>
            {soon(c.end) && <div className="text-xs text-[#e6c77e]">Échéance dans moins de 90 jours</div>}
            <div className="flex gap-2 mt-auto">
              <button className={btnLine} onClick={() => setEdit(c)}>Modifier</button>
              <button className={btnLine} onClick={() => confirm(`Supprimer ${c.name} ?`) && save(list.filter((x) => x.id !== c.id))}>Supprimer</button>
            </div>
          </article>
        ))}
      </div>
      {list.length === 0 && <div className="text-xs text-muted">Aucun contrat. Ajoute JDC, Lightspeed, PayGreen… pour voir les échéances dans le calendrier.</div>}
    </div>
  );
}
