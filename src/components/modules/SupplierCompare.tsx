"use client";
import { useEffect, useState } from "react";
import { eur, getJson } from "../ui";

type Row = { product: string; priceA: number; priceB: number; cheaper: string | null; savingPerMonth: number };
type Resp = { suppliers: string[]; a?: string; b?: string; rows: Row[]; totalSaving?: number; warning?: string };

export default function SupplierCompare() {
  const [a, setA] = useState<string>("");
  const [b, setB] = useState<string>("");
  const [months, setMonths] = useState(3);
  const [data, setData] = useState<Resp | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ months: String(months), ...(a ? { a } : {}), ...(b ? { b } : {}) });
    getJson<Resp>(`/api/compare?${q}`).then((d) => { setData(d); if (!a && d.a) setA(d.a); if (!b && d.b) setB(d.b); }).catch(() => setData({ suppliers: [], rows: [], warning: "Chargement impossible" }));
  }, [a, b, months]);

  if (!data) return <div className="text-xs text-muted">Chargement…</div>;
  if (data.warning) return <div className="text-xs text-muted">— · {data.warning}</div>;

  const select = (value: string, set: (v: string) => void, other: string) => (
    <select value={value} onChange={(e) => set(e.target.value)} className="rounded-lg bg-gold text-bg font-semibold px-3 min-h-9 text-xs">
      {data.suppliers.filter((s) => s !== other).map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {select(a, setA, b)}<span className="text-muted">vs</span>{select(b, setB, a)}
        <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className="rounded-lg border border-line-2 bg-bg px-3 min-h-9 text-xs">
          <option value={1}>Dernier mois</option><option value={3}>3 derniers mois</option><option value={6}>6 derniers mois</option><option value={12}>12 derniers mois</option>
        </select>
        <span className="text-muted">Seuls les fournisseurs avec des factures apparaissent. Économie estimée sur 1 unité par achat.</span>
      </div>
      <div className="overflow-auto rounded-lg">
        <table className="sheet w-full min-w-[620px] text-sm">
          <thead><tr>
            <th scope="col" className="text-left w-[34%]">Produit acheté chez les deux</th>
            <th scope="col" className="text-right w-[16%]">{a}</th>
            <th scope="col" className="text-right w-[16%]">{b}</th>
            <th scope="col" className="text-left w-[16%]">Le moins cher</th>
            <th scope="col" className="text-right w-[18%]">Économie / mois (est.)</th>
          </tr></thead>
          <tbody>
            {data.rows.length === 0 && <tr><td colSpan={5} className="text-center text-[#5c5a52]">Aucun produit commun sur la période</td></tr>}
            {data.rows.map((r) => (
              <tr key={r.product}>
                <th scope="row" className="text-left font-medium">{r.product}</th>
                <td className="text-right">{eur(r.priceA)}</td>
                <td className="text-right">{eur(r.priceB)}</td>
                <td>{r.cheaper ?? "égalité"}</td>
                <td className="text-right">{eur(r.savingPerMonth)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row" className="text-left">Si tout était acheté au moins cher</th><td /><td /><td /><td className="text-right font-semibold">{eur(data.totalSaving ?? 0)} / mois</td></tr></tfoot>
        </table>
      </div>
    </div>
  );
}
