"use client";
// Simulateur « et si… » : changer un prix ou retirer un plat, effet estimé par semaine.
import { useEffect, useState } from "react";
import { btnGold, getJson, input, sendJson } from "../ui";

type Res = { dish: string; before: { qty: number; ca: number; margin: number }; after: { qty: number; ca: number; margin: number }; delta: { ca: number; margin: number }; costEstimated: boolean; note: string; linked: Array<{ dish: string; share: number }>; stat: { avgPrice: number } };
const e0 = (n: number) => `${n >= 0 ? "" : "−"}${Math.abs(Math.round(n)).toLocaleString("fr-FR")} €`;
const s0 = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n)).toLocaleString("fr-FR")} €`;

export default function SimulatorTool() {
  const [dishes, setDishes] = useState<Array<{ dish: string; price: number }>>([]);
  const [dish, setDish] = useState("");
  const [mode, setMode] = useState<"prix" | "retirer">("prix");
  const [price, setPrice] = useState("");
  const [elas, setElas] = useState(-0.8);
  const [subst, setSubst] = useState(0.6);
  const [res, setRes] = useState<Res | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { getJson<{ dishes: Array<{ dish: string; price: number }> }>("/api/labo?tool=dishes").then((r) => setDishes(r.dishes)).catch(() => {}); }, []);
  const cur = dishes.find((d) => d.dish === dish);

  async function run(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setRes(null);
    try { setRes(await sendJson<Res>("/api/labo", "POST", { tool: "simulate", dish, remove: mode === "retirer", newPrice: mode === "prix" ? Number(price.replace(",", ".")) : undefined, elasticity: elas, substitution: subst })); }
    catch (x) { setErr(x instanceof Error ? x.message : "Simulation impossible"); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={run} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Plat
          <input list="sim-dishes" value={dish} onChange={(e) => setDish(e.target.value)} required placeholder="ex. Shôyu ramen" className={input} />
          <datalist id="sim-dishes">{dishes.map((d) => <option key={d.dish} value={d.dish} />)}</datalist>
        </label>
        <div role="group" aria-label="Changement" className="flex gap-1 rounded-xl border border-line bg-panel p-1">
          <button type="button" aria-pressed={mode === "prix"} onClick={() => setMode("prix")} className={`rounded-lg px-3 min-h-10 text-sm ${mode === "prix" ? "bg-gold text-bg font-semibold" : "text-ink-2"}`}>Changer le prix</button>
          <button type="button" aria-pressed={mode === "retirer"} onClick={() => setMode("retirer")} className={`rounded-lg px-3 min-h-10 text-sm ${mode === "retirer" ? "bg-gold text-bg font-semibold" : "text-ink-2"}`}>Retirer de la carte</button>
        </div>
        {mode === "prix" ? <>
          <label className="flex flex-col gap-1 text-xs text-muted">Nouveau prix TTC{cur ? ` (moyen : ${cur.price.toFixed(2).replace(".", ",")} €)` : ""}
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required className={input + " w-32"} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">Sensibilité des clients au prix
            <select value={elas} onChange={(e) => setElas(Number(e.target.value))} className={input}><option value={-0.4}>Faible (plat signature)</option><option value={-0.8}>Moyenne</option><option value={-1.4}>Forte (plat facile à remplacer)</option></select>
          </label>
        </> : (
          <label className="flex flex-col gap-1 text-xs text-muted">Clients qui prennent un autre plat
            <select value={subst} onChange={(e) => setSubst(Number(e.target.value))} className={input}><option value={0.4}>40 %</option><option value={0.6}>60 %</option><option value={0.8}>80 %</option></select>
          </label>
        )}
        <button type="submit" disabled={busy || !dish} className={btnGold}>{busy ? "Calcul…" : "Simuler"}</button>
      </form>
      {err && <p className="text-sm text-[var(--red)]" role="alert">{err}</p>}
      {res && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[["Ventes / semaine", `${Math.round(res.before.qty)} → ${Math.round(res.after.qty)}`, ""], ["CA / semaine", `${e0(res.before.ca)} → ${e0(res.after.ca)}`, s0(res.delta.ca)], ["Marge / semaine", `${e0(res.before.margin)} → ${e0(res.after.margin)}`, s0(res.delta.margin)]].map(([l, v, d]) => (
              <div key={l} className="rounded-xl border border-line bg-panel p-3 flex flex-col gap-1">
                <span className="text-xs text-muted">{l}</span>
                <span className="text-lg font-semibold">{v}</span>
                {d && <span className={`text-sm font-semibold ${d.startsWith("+") ? "text-[var(--green)]" : "text-[var(--red)]"}`}>{d}</span>}
              </div>
            ))}
          </div>
          <p className="text-xs text-ink-2">Estimation, pas une certitude : {res.note}.{res.costEstimated ? " Coût matière estimé à 28 % du prix HT faute de fiche technique complète." : " Coût matière tiré de la fiche technique."} Sur un an : environ {s0(res.delta.margin * 52)} de marge.</p>
          {res.linked.length > 0 && <p className="text-xs text-ink-2">Souvent commandé avec : {res.linked.map((l) => `${l.dish} (${Math.round(l.share * 100)} % des tickets)`).join(", ")}. {mode === "retirer" ? "Ces ventes liées peuvent baisser aussi." : ""}</p>}
        </div>
      )}
    </div>
  );
}
