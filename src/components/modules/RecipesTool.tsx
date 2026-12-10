"use client";
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, pill, sendJson } from "../ui";

type Recipe = { id: string; section: "resto" | "bar" | "test"; name: string; meta: string; ingredients: Array<{ item: string; qty: number; unit: string }>; steps: string; allergens: string };

const SECTIONS: Array<[Recipe["section"], string]> = [["resto", "Resto"], ["bar", "Bar & cocktails"], ["test", "En test"]];
const empty = (section: Recipe["section"]): Recipe => ({ id: crypto.randomUUID(), section, name: "", meta: "", ingredients: [{ item: "", qty: 0, unit: "" }], steps: "", allergens: "" });

export default function RecipesTool() {
  const [list, setList] = useState<Recipe[]>([]);
  const [section, setSection] = useState<Recipe["section"]>("bar");
  const [selId, setSelId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Recipe | null>(null);
  const [mult, setMult] = useState(1);
  const [q, setQ] = useState("");

  useEffect(() => { getJson<{ value: Recipe[] }>("/api/kv?key=recipes").then((d) => setList(d.value)).catch(() => {}); }, []);
  const save = async (next: Recipe[]) => { setList(next); await sendJson("/api/kv", "PUT", { key: "recipes", value: next }); };

  const shown = list.filter((r) => r.section === section && (!q || `${r.name} ${r.allergens} ${r.ingredients.map((i) => i.item).join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const sel = list.find((r) => r.id === selId) ?? shown[0];

  if (edit) {
    return (
      <div className="flex flex-col gap-3 max-w-3xl">
        <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Nom de la recette" aria-label="Nom" className={input + " text-lg"} />
        <input value={edit.meta} onChange={(e) => setEdit({ ...edit, meta: e.target.value })} placeholder="Résumé (ex. 2 sachets · 3 min)" aria-label="Résumé" className={input} />
        <div className="text-xs text-muted">Ingrédients (pour 1 recette)</div>
        {edit.ingredients.map((g, i) => (
          <div key={i} className="flex gap-2">
            <input value={g.item} onChange={(e) => setEdit({ ...edit, ingredients: edit.ingredients.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)) })} placeholder="Ingrédient" aria-label="Ingrédient" className={input + " flex-1"} />
            <input value={g.qty || ""} inputMode="decimal" onChange={(e) => setEdit({ ...edit, ingredients: edit.ingredients.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value.replace(",", ".")) || 0 } : x)) })} placeholder="Qté" aria-label="Quantité" className={input + " w-24"} />
            <input value={g.unit} onChange={(e) => setEdit({ ...edit, ingredients: edit.ingredients.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)) })} placeholder="Unité" aria-label="Unité" className={input + " w-28"} />
          </div>
        ))}
        <button className={btnLine + " self-start"} onClick={() => setEdit({ ...edit, ingredients: [...edit.ingredients, { item: "", qty: 0, unit: "" }] })}>+ Ingrédient</button>
        <textarea value={edit.steps} onChange={(e) => setEdit({ ...edit, steps: e.target.value })} rows={6} placeholder="Étapes (une par ligne)" aria-label="Étapes" className={input} />
        <input value={edit.allergens} onChange={(e) => setEdit({ ...edit, allergens: e.target.value })} placeholder="Allergènes" aria-label="Allergènes" className={input} />
        <div className="flex gap-2">
          <button className={btnGold} onClick={async () => { const exists = list.some((r) => r.id === edit.id); await save(exists ? list.map((r) => (r.id === edit.id ? edit : r)) : [...list, edit]); setSelId(edit.id); setEdit(null); }}>Enregistrer</button>
          <button className={btnLine} onClick={() => setEdit(null)}>Annuler</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" className="flex flex-wrap gap-1.5 items-center">
        {SECTIONS.map(([s, l]) => <button role="tab" aria-selected={section === s} key={s} onClick={() => { setSection(s); setSelId(null); }} className={`rounded-t-lg rounded-b-sm px-4 min-h-10 text-sm ${section === s ? "bg-gold text-bg font-semibold" : "bg-bg text-ink-2"}`}>{l}</button>)}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher : ingrédient, allergène…" aria-label="Chercher" className={input + " ml-auto min-w-60"} />
        <button className={btnGold} onClick={() => setEdit(empty(section))}>+ Nouvelle recette</button>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex-1 min-w-56 max-w-xs flex flex-col gap-1 rounded-xl bg-bg p-2">
          {shown.length === 0 && <div className="text-xs text-muted p-2">Aucune recette ici.</div>}
          {shown.map((r) => <button key={r.id} onClick={() => setSelId(r.id)} className={`text-left rounded-lg px-3 py-2 ${sel?.id === r.id ? "bg-line" : ""}`}><div className="text-sm">{r.name}</div><div className="text-[11px] text-muted">{r.meta}</div></button>)}
        </div>
        {sel && (
          <article className="flex-[3] min-w-80 rounded-xl border border-line p-5 flex flex-col gap-4">
            <div className="flex justify-between gap-2 flex-wrap">
              <h3 className="font-serif text-3xl font-semibold">{sel.name}</h3>
              <div className="flex gap-2">
                <button className={btnLine} onClick={() => window.print()}>Imprimer</button>
                <button className={btnLine} onClick={() => setEdit(sel)}>Modifier</button>
                <button className={btnLine} onClick={() => confirm("Supprimer cette recette ?") && save(list.filter((r) => r.id !== sel.id))}>Supprimer</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-6">
              <div className="flex-1 min-w-60">
                <div className="flex items-center mb-2"><span className="text-sm font-semibold">Ingrédients</span>
                  <div className="ml-auto flex gap-1">{[1, 2, 5, 10].map((m) => <button key={m} onClick={() => setMult(m)} className={pill(mult === m)}>×{m}</button>)}</div>
                </div>
                {sel.ingredients.map((g, i) => <div key={i} className="flex justify-between border-b border-line py-2 text-sm"><span>{g.item}</span><span className="text-gold">{+(g.qty * mult).toFixed(2)} {g.unit}</span></div>)}
              </div>
              <div className="flex-1 min-w-60">
                <div className="text-sm font-semibold mb-2">Étapes</div>
                <ol className="list-decimal pl-5 text-sm text-ink-2 leading-relaxed">{sel.steps.split("\n").filter(Boolean).map((s, i) => <li key={i}>{s}</li>)}</ol>
                {sel.allergens && <div className="text-xs text-muted mt-3">Allergènes : {sel.allergens}</div>}
              </div>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
