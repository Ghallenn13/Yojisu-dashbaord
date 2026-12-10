"use client";
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, pill, sendJson } from "../ui";

type Idea = { name: string; description: string; time: string; ingredients: Array<{ item: string; qty: string }>; steps: string[]; allergens: string[] };
type Rated = { name: string; type: string; rating: number; comment: string; idea: Idea; date: string };

export default function ChefTool() {
  const [type, setType] = useState("Cocktail");
  const [f, setF] = useState({ context: "", ingredients: "", maxCost: "", time: "", style: "Yojis'u", avoid: "", extra: "" });
  const [showConstraints, setShowConstraints] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tested, setTested] = useState<Rated[]>([]);

  useEffect(() => { getJson<{ value: Rated[] }>("/api/kv?key=chef:ideas").then((d) => setTested(d.value)).catch(() => {}); }, []);
  const saveTested = async (list: Rated[]) => { setTested(list); await sendJson("/api/kv", "PUT", { key: "chef:ideas", value: list }); };

  async function propose() {
    setBusy(true); setErr(null);
    try { setIdeas((await sendJson<{ ideas: Idea[] }>("/api/chef", "POST", { type, ...f })).ideas); setOpen(null); }
    catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-wrap gap-4">
      <div className="flex-1 min-w-72 max-w-sm flex flex-col gap-3">
        <div className="flex gap-1 rounded-lg bg-bg p-1">
          {["Plat", "Cocktail", "Dessert"].map((t) => <button key={t} onClick={() => setType(t)} className={`flex-1 rounded-md min-h-10 text-sm ${type === t ? "bg-gold text-bg font-semibold" : "text-muted"}`}>{t}</button>)}
        </div>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Ton idée, ton contexte
          <textarea
            value={f.context}
            onChange={(e) => setF({ ...f, context: e.target.value })}
            rows={6}
            placeholder={"Écris librement : l'envie, l'occasion, ce qui manque à la carte…\nex. « Un cocktail chaud pour la terrasse en janvier, qui rappelle le thé du soir au Japon, servi vite au comptoir. »"}
            className={input + " min-h-36 py-2 leading-relaxed resize-y"}
          />
        </label>
        <button onClick={() => setShowConstraints(!showConstraints)} aria-expanded={showConstraints} className="text-left text-xs text-gold">
          {showConstraints ? "▾" : "▸"} Contraintes précises (facultatif)
        </button>
        {showConstraints && ([["ingredients", "Ingrédients à utiliser", "hojicha, yuzu…"], ["maxCost", "Coût matière max", "ex. 2,50 €"], ["time", "Temps en service", "ex. 2 min"], ["avoid", "À éviter", "gluten, matériel absent…"], ["extra", "Précisions", "sans alcool possible…"]] as const).map(([k, l, ph]) => (
          <label key={k} className="flex flex-col gap-1 text-xs text-muted">{l}<input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={ph} className={input} /></label>
        ))}
        <div className="flex gap-1.5 flex-wrap">{["Yojis'u", "Izakaya", "Hiver", "Boutique"].map((s) => <button key={s} onClick={() => setF({ ...f, style: s })} className={pill(f.style === s)}>{s}</button>)}</div>
        <button onClick={propose} disabled={busy} className={btnGold}>{busy ? "Le chef réfléchit…" : "Proposer 3 idées"}</button>
        {err && <div className="text-xs text-[var(--red)]">{err}</div>}
      </div>

      <div className="flex-[3] min-w-80 flex flex-col gap-3">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {ideas.map((i, n) => (
            <article key={n} className="rounded-xl border border-line bg-bg p-4 flex flex-col gap-2">
              <h3 className="font-serif text-2xl font-semibold leading-tight">{i.name}</h3>
              <p className="text-xs text-ink-2 leading-relaxed">{i.description}</p>
              <div className="text-[11px] text-muted">{i.time}{i.allergens?.length ? ` · allergènes : ${i.allergens.join(", ")}` : ""}</div>
              {open === n && (
                <div className="text-xs text-ink-2 flex flex-col gap-2 border-t border-line pt-2">
                  <ul>{i.ingredients.map((g, k) => <li key={k}>{g.qty} — {g.item}</li>)}</ul>
                  <ol className="list-decimal pl-4">{i.steps.map((s, k) => <li key={k}>{s}</li>)}</ol>
                </div>
              )}
              <div className="flex gap-2 flex-wrap mt-auto">
                <button className={btnLine} onClick={() => setOpen(open === n ? null : n)}>{open === n ? "Masquer" : "Fiche technique"}</button>
                <button className="rounded-lg border border-gold text-gold px-3 min-h-11 text-sm" onClick={() => saveTested([...tested, { name: i.name, type, rating: 0, comment: "", idea: i, date: new Date().toISOString() }])}>Mettre en test</button>
              </div>
            </article>
          ))}
        </div>
        <div className="rounded-xl border border-line p-4">
          <div className="flex justify-between text-sm"><span className="font-semibold">En test · tes notes</span><span className="text-xs text-muted">Chaque note affine les prochaines propositions</span></div>
          {tested.length === 0 && <div className="text-xs text-muted mt-2">Aucune création en test.</div>}
          {tested.map((t, k) => (
            <div key={k} className="flex flex-wrap gap-3 items-center py-2 border-b border-line last:border-0 text-sm">
              <span className="flex-1 min-w-40">{t.name} <span className="text-xs text-muted">· {t.type}</span></span>
              <div className="flex">{[1, 2, 3, 4, 5].map((s) => <button key={s} aria-label={`${s} sur 5`} onClick={() => saveTested(tested.map((x, j) => (j === k ? { ...x, rating: s } : x)))} className={`px-0.5 text-lg ${s <= t.rating ? "text-gold" : "text-[#5a5446]"}`}>★</button>)}</div>
              <input defaultValue={t.comment} onBlur={(e) => saveTested(tested.map((x, j) => (j === k ? { ...x, comment: e.target.value } : x)))} placeholder="commentaire" aria-label={`Commentaire ${t.name}`} className={input + " min-w-48"} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
