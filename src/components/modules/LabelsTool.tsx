"use client";
import { useRef, useState } from "react";
import { btnGold, eur } from "../ui";

type Line = { product: string; qty: number; unitPriceHT: number; category: string; vat: number; subtitle: string; salePriceTTC: number };

export default function LabelsTool() {
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  async function read(file?: File) {
    if (!file) return;
    setBusy(true); setErr(null);
    const fd = new FormData(); fd.append("file", file);
    try {
      const r = await fetch("/api/labels", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setLines(d.lines);
    } catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(false); }
  }

  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className={`rounded-lg px-4 py-3 ${lines.length ? "bg-[var(--green-bg)] text-[var(--green)]" : "bg-gold-soft text-[#e6c77e] border border-gold"}`}>1 · Déposer la facture</span>
        <span className={`rounded-lg px-4 py-3 ${lines.length ? "bg-gold-soft text-[#e6c77e] border border-gold" : "bg-bg text-muted"}`}>2 · Vérifier les lignes</span>
        <span className="rounded-lg px-4 py-3 bg-bg text-muted">3 · Générer étiquettes, fiches A6 et import caisse</span>
      </div>
      <button onClick={() => ref.current?.click()} className="rounded-xl border-2 border-dashed border-[#4a463c] p-5 text-sm text-gold font-semibold">{busy ? "Lecture de la facture…" : "Choisir la facture d'arrivage (PDF ou photo)"}</button>
      <input ref={ref} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => read(e.target.files?.[0])} />
      {err && <div className="text-xs text-[var(--red)]">{err}</div>}
      {lines.length > 0 && (
        <>
          <p className="text-xs text-muted">Prix = HT × 2,3 + TVA (alcools × 1,7), arrondi au dixième. Tout est modifiable.</p>
          <div className="overflow-auto rounded-lg">
            <table className="sheet w-full min-w-[720px] text-sm">
              <thead><tr><th scope="col" className="text-left w-[28%]">Produit</th><th scope="col" className="text-right w-[8%]">Qté</th><th scope="col" className="text-right w-[12%]">Achat HT</th><th scope="col" className="text-left w-[12%]">Catégorie</th><th scope="col" className="text-right w-[12%]">Prix TTC</th><th scope="col" className="text-left w-[28%]">Sous-titre</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <th scope="row" className="text-left font-medium">{l.product}</th>
                    <td className="text-right">{l.qty}</td>
                    <td className="text-right">{eur(l.unitPriceHT)}</td>
                    <td>{l.category}</td>
                    <td className="text-right font-semibold">{eur(l.salePriceTTC)}</td>
                    <td className="!p-1"><input aria-label={`Sous-titre ${l.product}`} value={l.subtitle} onChange={(e) => set(i, { subtitle: e.target.value })} className="w-full rounded bg-[#fff8e1] px-2 py-1.5" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className={btnGold + " self-start"} onClick={() => alert("Prochaine étape : brancher ton modèle d'étiquettes (etiquettes.py) et l'import Zelty.")}>Générer les documents</button>
        </>
      )}
    </div>
  );
}
