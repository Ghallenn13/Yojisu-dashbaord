"use client";
// Fiches techniques : liste des plats (CA, ratio matière, marge) et fiche d'un plat, reliée aux prix des factures.
import { useEffect, useMemo, useState } from "react";
import { btnGold, btnLine, getJson, input, sendJson } from "../ui";
import { computeFiche, lineCost, TARGET_RATIO, type BaseUnit, type Fiche, type FicheCalc, type FicheLine, type PriceRef, type QtyUnit } from "@/lib/fiches";

type DishStat = { dish: string; category: string; qty: number; ca: number; avgPrice: number; takeawayShare: number };
type Product = { key: string; supplier: string; product: string; unit: string; price: number; date: string };
type Data = { stats: { from: string; to: string; list: DishStat[]; total: number }; fiches: Record<string, Fiche>; calcs: Record<string, FicheCalc>; prices: Record<string, PriceRef>; products: Product[] };

const e2 = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const e0 = (n: number) => Math.round(n).toLocaleString("fr-FR") + " €";
const pct = (r: number) => (r * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + " %";
const fr = (iso: string) => iso.split("-").reverse().join("/");
const label = (p: Product) => `${p.product} · ${p.supplier}`;
const cellIn = "w-full rounded bg-[#2a2416] text-[#F3E3B5] px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-gold";
const emptyFiche = (dish: string): Fiche => ({ dish, portions: 1, lines: [], takeawayCost: 0, tvaIn: 10, tvaOut: 5.5, updatedAt: "" });
const emptyLine = (): FicheLine => ({ name: "", qty: 0, unit: "g", baseUnit: "kg" });

export default function FichesTool() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const load = () => getJson<Data>("/api/fiches").then(setData).catch((e) => setErr(e instanceof Error ? e.message : "Chargement impossible"));
  useEffect(() => { load(); }, []);

  if (err) return <p className="text-sm text-[var(--red)]" role="alert">{err}</p>;
  if (!data) return <p className="text-xs text-muted">Chargement des ventes et des prix…</p>;
  if (open) return <Editor data={data} dish={open} onClose={() => { setOpen(null); load(); }} />;

  const list = data.stats.list;
  const top = list.slice(0, 10);
  const done = (d: string) => !!data.fiches[d] && data.fiches[d].lines.length > 0 && data.calcs[d]?.missing.length === 0;
  const covered = list.filter((d) => done(d.dish)).reduce((a, d) => a + d.ca, 0);
  const weighted = list.filter((d) => done(d.dish));
  const avgRatio = weighted.length ? weighted.reduce((a, d) => a + data.calcs[d.dish].ratioIn * d.ca, 0) / weighted.reduce((a, d) => a + d.ca, 0) : null;
  const shown = q ? list.filter((d) => d.dish.toLowerCase().includes(q.toLowerCase())) : list.slice(0, 20);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Kpi label="Fiches complètes (top 10)" value={`${top.filter((d) => done(d.dish)).length} / ${top.length}`} />
        <Kpi label="Part du CA couverte" value={data.stats.total ? pct(covered / data.stats.total) : "—"} />
        <Kpi label="Ratio matière moyen" value={avgRatio === null ? "—" : pct(avgRatio)} tone={avgRatio !== null && avgRatio > TARGET_RATIO ? "warn" : undefined} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un plat" aria-label="Chercher un plat" className={input + " flex-1 min-w-56"} />
        <span className="text-xs text-muted">Ventes du {fr(data.stats.from)} au {fr(data.stats.to)} · commence par les plats du haut</span>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="text-xs text-muted bg-panel">
            <th scope="col" className="text-left font-normal px-3 py-2" style={{ width: "30%" }}>Plat</th>
            <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "12%" }}>Prix moyen TTC</th>
            <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "10%" }}>Vendus</th>
            <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "12%" }}>CA TTC</th>
            <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "11%" }}>Ratio matière</th>
            <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "11%" }}>Marge / portion</th>
            <th scope="col" className="text-left font-normal px-3 py-2" style={{ width: "14%" }}>Fiche</th>
          </tr></thead>
          <tbody>
            {shown.map((d) => {
              const f = data.fiches[d.dish], c = data.calcs[d.dish];
              const status = !f || !f.lines.length ? ["À faire", "bg-[#1f1e1a] text-ink-2"] : c.missing.length ? [`${c.missing.length} prix manquant${c.missing.length > 1 ? "s" : ""}`, "bg-[#2a2416] text-[#F3E3B5]"] : c.ratioIn > TARGET_RATIO ? ["Au-dessus de 28 %", "bg-[var(--red-bg)] text-[var(--red)]"] : ["Complète", "bg-[#1d2a20] text-[#B7E3C0]"];
              return (
                <tr key={d.dish} className="border-t border-line">
                  <th scope="row" className="text-left font-medium px-3 py-2"><button onClick={() => setOpen(d.dish)} className="text-left text-gold hover:underline min-h-9">{d.dish}</button></th>
                  <td className="text-right px-3 py-2">{e2(d.avgPrice)}</td>
                  <td className="text-right px-3 py-2">{d.qty.toLocaleString("fr-FR")}</td>
                  <td className="text-right px-3 py-2">{e0(d.ca)}</td>
                  <td className="text-right px-3 py-2">{f?.lines.length ? pct(c.ratioIn) : "—"}</td>
                  <td className="text-right px-3 py-2">{f?.lines.length ? e2(c.marginIn) : "—"}</td>
                  <td className="px-3 py-2"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs whitespace-nowrap ${status[1]}`}>{status[0]}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Formules et boutique exclues. Le ratio se calcule sur le prix HT sur place ; objectif ≤ 28 %.</p>
    </div>
  );
}

function Kpi({ label: l, value, tone }: { label: string; value: string; tone?: "warn" }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3 flex flex-col gap-1">
      <span className="text-xs text-muted">{l}</span>
      <span className={`font-serif text-3xl font-semibold leading-none ${tone ? "text-[#E6C77E]" : "text-ink"}`}>{value}</span>
    </div>
  );
}

function Editor({ data, dish, onClose }: { data: Data; dish: string; onClose: () => void }) {
  const stat = data.stats.list.find((d) => d.dish === dish);
  const [f, setF] = useState<Fiche>(() => data.fiches[dish] ?? emptyFiche(dish));
  const [out, setOut] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [hint, setHint] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const byLabel = useMemo(() => new Map(data.products.map((p) => [label(p), p])), [data.products]);
  const c = computeFiche(f, data.prices, stat?.avgPrice ?? 0);
  const setLine = (i: number, patch: Partial<FicheLine>) => setF({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  async function save() {
    setBusy("save"); setMsg("");
    try { const r = await sendJson<{ fiche: Fiche }>("/api/fiches", "PUT", { fiche: f }); setF(r.fiche); setMsg("Fiche enregistrée."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Enregistrement impossible"); }
    finally { setBusy(null); }
  }
  async function suggest() {
    setBusy("ia"); setMsg("");
    try {
      const r = await sendJson<{ lines: FicheLine[]; remarque: string }>("/api/fiches/suggest", "POST", { dish, hint });
      setF({ ...f, lines: [...f.lines, ...r.lines.map((l) => ({ ...emptyLine(), ...l }))] });
      setMsg(`Proposition ajoutée : vérifie chaque grammage avant d'enregistrer.${r.remarque ? ` ${r.remarque}` : ""}`);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Proposition impossible"); }
    finally { setBusy(null); }
  }
  async function remove() {
    if (!confirmDel) { setConfirmDel(true); return; }
    await fetch(`/api/fiches?dish=${encodeURIComponent(dish)}`, { method: "DELETE" });
    onClose();
  }
  const ratio = out ? c.ratioOut : c.ratioIn;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onClose} className={btnLine}>‹ Tous les plats</button>
        <h3 className="font-serif text-3xl text-gold flex-1 min-w-48">{dish}</h3>
        <div role="group" aria-label="Mode de vente" className="flex gap-1 rounded-xl border border-line bg-panel p-1">
          <button onClick={() => setOut(false)} aria-pressed={!out} className={`rounded-lg px-3 min-h-10 text-sm ${!out ? "bg-gold text-bg font-semibold" : "text-ink-2"}`}>Sur place · {f.tvaIn} %</button>
          <button onClick={() => setOut(true)} aria-pressed={out} className={`rounded-lg px-3 min-h-10 text-sm ${out ? "bg-gold text-bg font-semibold" : "text-ink-2"}`}>À emporter · {f.tvaOut} %</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label={`Prix de vente TTC · ${f.priceOverride ? "carte" : "moyen encaissé"}`} value={e2(c.priceTTC)} />
        <Kpi label={`Coût matière HT${out && f.takeawayCost ? " · contenant compris" : ""}`} value={e2(out ? c.costOut : c.cost)} />
        <Kpi label="Ratio matière (objectif ≤ 28 %)" value={c.priceTTC ? pct(ratio) : "—"} tone={ratio > TARGET_RATIO ? "warn" : undefined} />
        <Kpi label="Marge brute HT / portion" value={e2(out ? c.marginOut : c.marginIn)} />
      </div>

      {(c.hikes.length > 0 || c.missing.length > 0) && (
        <div className="flex flex-col gap-1 rounded-xl border border-[#5a4a24] bg-[#2a2416] p-3 text-sm text-[#E8DCC0]" role="status">
          {c.hikes.map((h) => <span key={h.name}>{h.name} : {e2(h.from)} → {e2(h.to)} par unité, soit +{e2(h.extra)} par portion.</span>)}
          {c.missing.length > 0 && <span>Prix manquant pour : {c.missing.join(", ")}. Choisis le produit de facture ou saisis un prix.</span>}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[980px] text-sm">
          <thead><tr className="text-xs text-muted bg-panel">
            <th scope="col" className="text-left font-normal px-2 py-2" style={{ width: "20%" }}>Ingrédient</th>
            <th scope="col" className="text-left font-normal px-2 py-2" style={{ width: "13%" }}>Quantité / portion</th>
            <th scope="col" className="text-left font-normal px-2 py-2" style={{ width: "30%" }}>Produit de facture</th>
            <th scope="col" className="text-left font-normal px-2 py-2" style={{ width: "15%" }}>Contenance ou prix maison</th>
            <th scope="col" className="text-right font-normal px-2 py-2" style={{ width: "10%" }}>Coût</th>
            <th scope="col" className="text-right font-normal px-2 py-2" style={{ width: "7%" }}>Part</th>
            <th scope="col" className="px-2 py-2" style={{ width: "5%" }}><span className="sr-only">Retirer</span></th>
          </tr></thead>
          <tbody>
            {f.lines.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-center text-muted">Ajoute les ingrédients, ou demande une première proposition à l&apos;IA.</td></tr>}
            {f.lines.map((l, i) => {
              const p = l.product ? data.products.find((x) => x.key === l.product) : undefined;
              const lc = lineCost(l, data.prices, f.portions);
              return (
                <tr key={i} className="border-t border-line align-top">
                  <td className="px-2 py-1.5"><input aria-label="Ingrédient" value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} className={cellIn} />{l.note && <span className="text-[11px] text-muted">{l.note}</span>}</td>
                  <td className="px-2 py-1.5"><div className="flex gap-1">
                    <input aria-label="Quantité" inputMode="decimal" value={l.qty || ""} onChange={(e) => setLine(i, { qty: Number(e.target.value.replace(",", ".")) || 0 })} className={cellIn + " text-right"} />
                    <select aria-label="Unité" value={l.unit} onChange={(e) => { const u = e.target.value as QtyUnit; setLine(i, { unit: u, baseUnit: (u === "g" || u === "kg" ? "kg" : u === "ml" || u === "L" ? "L" : "pièce") as BaseUnit }); }} className="rounded bg-bg border border-line-2 px-1 text-sm">
                      <option>g</option><option>kg</option><option>ml</option><option>L</option><option>pièce</option>
                    </select>
                  </div></td>
                  <td className="px-2 py-1.5">
                    <input aria-label="Produit de facture" list="fiche-products" defaultValue={p ? label(p) : ""} placeholder="Chercher dans les factures…" onChange={(e) => { const m = byLabel.get(e.target.value); setLine(i, { product: m?.key, manualPrice: m ? undefined : l.manualPrice }); }} className="w-full rounded bg-bg border border-line-2 px-2 py-1.5 text-sm" />
                    {p && <span className="text-[11px] text-muted">{e2(p.price)} HT / {p.unit || "unité"} · facture du {fr(p.date)}</span>}
                  </td>
                  <td className="px-2 py-1.5">
                    {l.product ? (
                      <label className="flex items-center gap-1 text-xs text-muted"><span className="sr-only">Contenance de l&apos;unité facturée</span>
                        <input inputMode="decimal" value={l.packSize ?? ""} placeholder="1" onChange={(e) => setLine(i, { packSize: Number(e.target.value.replace(",", ".")) || undefined })} className={cellIn + " text-right w-20"} /> {l.baseUnit} / {p?.unit || "unité"}
                      </label>
                    ) : (
                      <label className="flex items-center gap-1 text-xs text-muted"><span className="sr-only">Prix maison par {l.baseUnit}</span>
                        <input inputMode="decimal" value={l.manualPrice ?? ""} placeholder="prix" onChange={(e) => setLine(i, { manualPrice: e.target.value === "" ? undefined : Number(e.target.value.replace(",", ".")) || 0 })} className={cellIn + " text-right w-20"} /> € / {l.baseUnit}
                      </label>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right">{lc === null ? <span className="text-[#E6C77E]">prix ?</span> : e2(lc)}</td>
                  <td className="px-2 py-1.5 text-right text-muted">{lc !== null && c.cost ? Math.round((lc / c.cost) * 100) + " %" : ""}</td>
                  <td className="px-2 py-1.5 text-right"><button onClick={() => setF({ ...f, lines: f.lines.filter((_, j) => j !== i) })} aria-label={`Retirer ${l.name || "la ligne"}`} className="text-muted hover:text-[var(--red)] min-h-9 px-2">×</button></td>
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="border-t border-line-2 font-semibold"><th scope="row" className="text-left px-2 py-2">Total matière</th><td /><td /><td /><td className="text-right px-2 py-2">{e2(c.cost)}</td><td className="text-right px-2 py-2 text-muted">{f.lines.length ? "100 %" : ""}</td><td /></tr></tfoot>
        </table>
        <datalist id="fiche-products">{data.products.map((p) => <option key={p.key} value={label(p)} />)}</datalist>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <button onClick={() => setF({ ...f, lines: [...f.lines, emptyLine()] })} className={btnLine}>+ Ajouter un ingrédient</button>
        <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Précisions pour l&apos;IA (facultatif)
          <input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="ex. bouillon maison, 2 tranches de chashu" className={input} />
        </label>
        <button onClick={suggest} disabled={!!busy} className={btnLine}>{busy === "ia" ? "Proposition…" : "Proposer les grammages avec l'IA"}</button>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-line p-3">
        <label className="flex flex-col gap-1 text-xs text-muted">Contenant à emporter (€ HT)
          <input inputMode="decimal" value={f.takeawayCost || ""} onChange={(e) => setF({ ...f, takeawayCost: Number(e.target.value.replace(",", ".")) || 0 })} className={input + " w-32"} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">TVA sur place
          <select value={f.tvaIn} onChange={(e) => setF({ ...f, tvaIn: Number(e.target.value) })} className={input}><option value={10}>10 %</option><option value={20}>20 % (alcool)</option></select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Prix de la carte TTC (facultatif)
          <input inputMode="decimal" value={f.priceOverride ?? ""} placeholder={stat ? e2(stat.avgPrice) : ""} onChange={(e) => setF({ ...f, priceOverride: e.target.value === "" ? undefined : Number(e.target.value.replace(",", ".")) || undefined })} className={input + " w-32"} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Recette pour
          <input inputMode="numeric" value={f.portions} onChange={(e) => setF({ ...f, portions: Math.max(1, Number(e.target.value) || 1) })} className={input + " w-20"} />
        </label>
        <span className="text-xs text-muted self-center">portion(s) · prix minimum pour 28 % : {e2(c.minPriceIn)} TTC{stat ? ` · ${stat.qty} vendus sur 30 j, marge ${e0(stat.qty * c.marginIn)}` : ""}</span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={!!busy} className={btnGold}>{busy === "save" ? "Enregistrement…" : "Enregistrer la fiche"}</button>
        {data.fiches[dish] && <button onClick={remove} className="text-sm text-muted hover:text-[var(--red)] min-h-11 px-2">{confirmDel ? "Confirmer la suppression" : "Supprimer la fiche"}</button>}
        {msg && <span className="text-xs text-ink-2" role="status">{msg}</span>}
      </div>
    </div>
  );
}
