"use client";
// Inventaire par fournisseur, dans un tableau façon Excel modifiable.
import { useEffect, useMemo, useState } from "react";
import type { InvProduct, Inventory as Inv } from "@/app/api/inventory/route";
import { btnGold, btnLine, eur, getJson, input, sendJson } from "../ui";

type Resp = { products: InvProduct[]; suppliers: string[]; history: Inv[]; warning?: string };

export default function Inventory() {
  const [data, setData] = useState<Resp | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [np, setNp] = useState({ product: "", supplier: "", unit: "", unitPrice: "" });

  const load = () => getJson<Resp>("/api/inventory").then((d) => { setData(d); setSel((s) => (s.length ? s : d.suppliers.slice(0, 2))); });
  useEffect(() => { load().catch(() => setMsg("Chargement impossible")); }, []);

  const key = (p: InvProduct) => `${p.supplier}|${p.product}`;
  const rows = useMemo(() => (data?.products ?? []).filter((p) => sel.includes(p.supplier)), [data, sel]);
  const num = (s: string | undefined) => Number(String(s ?? "").replace(",", ".")) || 0;
  const total = rows.reduce((s, p) => s + num(qty[key(p)]) * p.unitPrice, 0);
  const lines = rows.map((p) => ({ ...p, qty: num(qty[key(p)]) }));

  async function save() {
    await sendJson("/api/inventory", "POST", { suppliers: sel, lines });
    setMsg("Inventaire enregistré.");
    load();
  }
  async function exportXlsx() {
    const r = await fetch("/api/inventory/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }) });
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Inventaire_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
  }
  async function addProduct() {
    await sendJson("/api/inventory", "POST", { addProduct: np });
    setAdding(false);
    setNp({ product: "", supplier: "", unit: "", unitPrice: "" });
    load();
  }

  if (!data) return <div className="text-xs text-muted">{msg ?? "Chargement…"}</div>;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">Fournisseurs à inventorier</div>
          <span className="text-xs text-muted">{sel.length} sélectionné(s) · autant que tu veux</span>
        </div>
        <div role="group" aria-label="Fournisseurs" className="flex flex-wrap gap-2 mt-2">
          {data.suppliers.map((s) => {
            const on = sel.includes(s);
            return (
              <button key={s} aria-pressed={on} onClick={() => setSel(on ? sel.filter((x) => x !== s) : [...sel, s])} className={`rounded-lg px-3.5 min-h-10 text-sm ${on ? "bg-gold text-bg font-semibold" : "border border-line-2 text-ink-2"}`}>
                {on ? "✓" : "+"} {s}
              </button>
            );
          })}
          {data.suppliers.length > 0 && <button onClick={() => setSel(data.suppliers)} className="rounded-lg border border-dashed border-[#4a463c] text-muted px-3.5 min-h-10 text-sm">Tout sélectionner</button>}
        </div>
        {data.warning && <p className="text-xs text-muted mt-2">{data.warning}</p>}
      </div>

      <div className="rounded-xl overflow-hidden bg-[#f7f5f0] text-[#22201a]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#e9e6dd] border-b border-[#d4d0c4] text-xs">
          <span className="font-semibold">Inventaire du {new Date().toLocaleDateString("fr-FR")}</span>
          <span className="text-[#5c5a52]">· saisis les quantités directement dans les cases jaunes</span>
          <button onClick={exportXlsx} className="ml-auto rounded-md border border-[#c9c4b6] bg-white px-3 min-h-8">Télécharger en Excel</button>
        </div>
        <div className="overflow-auto max-h-[60vh]">
          <table className="sheet w-full min-w-[760px] text-sm">
            <thead><tr>
              <th scope="col" className="text-left w-[26%]">Produit</th>
              <th scope="col" className="text-left w-[14%]">Fournisseur</th>
              <th scope="col" className="text-left w-[10%]">Unité</th>
              <th scope="col" className="text-right w-[12%]">Prix unitaire HT</th>
              <th scope="col" className="text-left w-[16%]">Source du prix</th>
              <th scope="col" className="text-right w-[10%]">Quantité</th>
              <th scope="col" className="text-right w-[12%]">Valeur</th>
            </tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className="text-center text-[#5c5a52]">Sélectionne au moins un fournisseur</td></tr>}
              {rows.map((p) => {
                const k = key(p);
                return (
                  <tr key={k}>
                    <th scope="row" className="text-left font-medium">{p.product}</th>
                    <td>{p.supplier}</td>
                    <td className="text-[#5c5a52]">{p.unit}</td>
                    <td className="text-right">{eur(p.unitPrice)}</td>
                    <td className="text-xs text-[#5c5a52]">{p.source}{p.priceDate ? ` · ${p.priceDate}` : ""}</td>
                    <td className="!p-1"><input aria-label={`Quantité ${p.product}`} inputMode="decimal" placeholder="0" value={qty[k] ?? ""} onChange={(e) => setQty({ ...qty, [k]: e.target.value })} className="w-full text-right rounded bg-[#fff8e1] px-2 py-1.5 outline-none focus:ring-2 focus:ring-[#d2ae5c]" /></td>
                    <td className="text-right">{eur(num(qty[k]) * p.unitPrice)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><th scope="row" className="text-left">Total</th><td /><td /><td /><td /><td /><td className="text-right font-semibold">{eur(total)}</td></tr></tfoot>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 bg-[#efede7] border-t border-[#d4d0c4]">
          <span className="text-xs text-[#5c5a52] flex-1 min-w-60">Prix repris des factures du Drive traitées par tes scripts, ou importées depuis le hub.</span>
          <button onClick={() => setAdding(!adding)} className="rounded-lg border border-[#c9c4b6] bg-white px-3 min-h-10 text-sm">+ Ajouter un produit</button>
          <button onClick={save} disabled={!rows.length} className="rounded-lg bg-[#12110e] text-[#f7f5f0] font-semibold px-4 min-h-10 text-sm">Enregistrer l&apos;inventaire</button>
        </div>
      </div>

      {adding && (
        <div className="flex flex-wrap gap-2 items-end">
          {(["product", "supplier", "unit", "unitPrice"] as const).map((f) => (
            <label key={f} className="flex flex-col gap-1 text-xs text-muted">
              {{ product: "Produit", supplier: "Fournisseur", unit: "Unité", unitPrice: "Prix HT" }[f]}
              <input value={np[f]} onChange={(e) => setNp({ ...np, [f]: e.target.value })} className={input} />
            </label>
          ))}
          <button onClick={addProduct} disabled={!np.product || !np.supplier} className={btnGold}>Ajouter</button>
        </div>
      )}
      {msg && <div className="text-xs text-[var(--green)]">{msg}</div>}

      {data.history.length > 0 && (
        <div className="flex flex-wrap gap-4 text-sm items-center">
          <span className="font-semibold">Inventaires précédents</span>
          {data.history.map((h) => (
            <span key={h.date} className="text-muted">{new Date(h.date).toLocaleDateString("fr-FR")} · {h.suppliers.join(", ")} · {eur(h.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))}</span>
          ))}
          <button className={btnLine} onClick={() => setMsg("La comparaison détaillée arrive dans la prochaine version.")}>Comparer deux inventaires</button>
        </div>
      )}
    </div>
  );
}
