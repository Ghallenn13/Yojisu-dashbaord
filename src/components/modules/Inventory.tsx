"use client";
// Inventaire par fournisseur, dans un tableau façon Excel modifiable.
import { useEffect, useMemo, useRef, useState } from "react";
import type { InvProduct, Inventory as Inv } from "@/app/api/inventory/route";
import { btnGold, btnLine, eur, getJson, input, sendJson } from "../ui";

type Resp = { products: InvProduct[]; suppliers: string[]; otherSuppliers?: string[]; history: Inv[]; warning?: string };
type Imported = { supplier: string; date: string; number: string; lines: Array<{ product: string; unit: string; unitPrice: number; qty: number; keep: boolean }> };

export default function Inventory() {
  const [data, setData] = useState<Resp | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [np, setNp] = useState({ product: "", supplier: "", unit: "", unitPrice: "" });
  const [imp, setImp] = useState<Imported | null>(null);
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Facture d'un fournisseur sans prix dans le Drive : Claude la lit et propose ses produits.
  async function readInvoice(f: File) {
    setReading(true); setMsg(null);
    try {
      const fd = new FormData(); fd.append("file", f); fd.append("kind", "invoice");
      const r = await fetch("/api/read-document", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      const known = [...(data?.suppliers ?? []), ...(data?.otherSuppliers ?? [])];
      const guess = known.find((k) => k.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(String(d.invoice.supplier).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 5))) ?? d.invoice.supplier;
      setImp({ ...d.invoice, supplier: guess, lines: d.invoice.lines.map((l: Imported["lines"][number]) => ({ ...l, keep: true })) });
    } catch (e) { setMsg(e instanceof Error ? e.message : "Lecture impossible"); }
    finally { setReading(false); }
  }
  async function saveImported() {
    if (!imp) return;
    const kept = imp.lines.filter((l) => l.keep);
    await sendJson("/api/inventory", "POST", { addProducts: kept.map((l) => ({ product: l.product, supplier: imp.supplier, unit: l.unit, unitPrice: l.unitPrice, priceDate: imp.date, source: `facture ${imp.number || "importée"}` })) });
    setMsg(`${kept.length} produit${kept.length > 1 ? "s" : ""} ${imp.supplier} ajouté${kept.length > 1 ? "s" : ""}.`);
    setSel((s) => (s.includes(imp.supplier) ? s : [...s, imp.supplier]));
    setImp(null);
    load();
  }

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
  async function exportXlsx(ls = lines, day = new Date().toISOString().slice(0, 10)) {
    const r = await fetch("/api/inventory/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines: ls }) });
    const blob = await r.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Inventaire_${day}.xlsx`;
    a.click();
  }
  // Inventaire rempli hors du hub (Excel) → enregistré pour le ressortir plus tard.
  const filledRef = useRef<HTMLInputElement>(null);
  const [filledDate, setFilledDate] = useState(new Date().toISOString().slice(0, 10));
  async function importFilled(f: File) {
    const fd = new FormData(); fd.append("file", f); fd.append("date", filledDate);
    const r = await fetch("/api/inventory/import", { method: "POST", body: fd });
    const j = await r.json();
    setMsg(r.ok ? `Inventaire du ${filledDate.split("-").reverse().join("/")} enregistré (${j.inventory.lines.length} produits).` : j.error ?? "Import impossible");
    if (r.ok) load();
  }
  function reopen(h: Inv) {
    setSel(h.suppliers.length ? h.suppliers : sel);
    setQty(Object.fromEntries(h.lines.map((l) => [`${l.supplier}|${l.product}`, String(l.qty).replace(".", ",")])));
    setMsg(`Quantités de l'inventaire du ${new Date(h.date).toLocaleDateString("fr-FR")} reprises dans le tableau.`);
  }
  async function removeInv(h: Inv) {
    if (!confirmDel || confirmDel !== h.date) { setConfirmDel(h.date); return; }
    await fetch(`/api/inventory?date=${encodeURIComponent(h.date)}`, { method: "DELETE" });
    setConfirmDel(null); load();
  }
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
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
        {!!data.otherSuppliers?.length && (
          <details className="mt-3">
            <summary className="text-xs text-muted cursor-pointer">Autres fournisseurs de tes factures, sans liste de produits ({data.otherSuppliers.length})</summary>
            <p className="text-xs text-muted mt-2">Tes scripts n&apos;enregistrent pas leurs prix ligne par ligne. Importe une de leurs factures pour avoir leurs produits.</p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {data.otherSuppliers.map((s) => <span key={s} className="rounded-lg border border-line-2 px-2.5 py-1 text-xs text-ink-2">{s}</span>)}
            </div>
          </details>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <button onClick={() => fileRef.current?.click()} disabled={reading} className={btnLine}>{reading ? "Lecture de la facture…" : "Importer une facture (PDF ou photo)"}</button>
          <span className="text-xs text-muted">pour ajouter les produits et les prix d&apos;un fournisseur absent de la liste</span>
          <input ref={fileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) readInvoice(f); e.target.value = ""; }} />
        </div>
        {imp && (
          <div className="mt-3 rounded-xl border border-line p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs text-muted">Fournisseur
                <input list="inv-suppliers" value={imp.supplier} onChange={(e) => setImp({ ...imp, supplier: e.target.value })} className={input} />
                <datalist id="inv-suppliers">{[...data.suppliers, ...(data.otherSuppliers ?? [])].map((s) => <option key={s} value={s} />)}</datalist>
              </label>
              <span className="text-xs text-muted">Facture {imp.number || "—"} du {imp.date ? imp.date.split("-").reverse().join("/") : "—"} · décoche ce qui ne se compte pas en inventaire</span>
            </div>
            <div className="overflow-auto rounded-lg">
              <table className="sheet w-full min-w-[560px] text-sm">
                <thead><tr><th scope="col" className="w-10">Garder</th><th scope="col" className="text-left">Produit</th><th scope="col" className="text-left w-24">Unité</th><th scope="col" className="text-right w-28">Prix HT</th></tr></thead>
                <tbody>
                  {imp.lines.map((l, i) => (
                    <tr key={i} className={l.keep ? "" : "opacity-45"}>
                      <td className="text-center"><input type="checkbox" aria-label={`Garder ${l.product}`} checked={l.keep} onChange={(e) => setImp({ ...imp, lines: imp.lines.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)) })} className="size-5 accent-[#D2AE5C]" /></td>
                      <td className="!p-1"><input aria-label="Produit" value={l.product} onChange={(e) => setImp({ ...imp, lines: imp.lines.map((x, j) => (j === i ? { ...x, product: e.target.value } : x)) })} className="w-full rounded bg-[#fff8e1] px-2 py-1.5" /></td>
                      <td className="!p-1"><input aria-label="Unité" value={l.unit} onChange={(e) => setImp({ ...imp, lines: imp.lines.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)) })} className="w-full rounded bg-[#fff8e1] px-2 py-1.5" /></td>
                      <td className="!p-1"><input aria-label="Prix HT" inputMode="decimal" value={l.unitPrice} onChange={(e) => setImp({ ...imp, lines: imp.lines.map((x, j) => (j === i ? { ...x, unitPrice: Number(e.target.value.replace(",", ".")) || 0 } : x)) })} className="w-full rounded bg-[#fff8e1] px-2 py-1.5 text-right" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-2">
              <button onClick={saveImported} disabled={!imp.supplier || !imp.lines.some((l) => l.keep)} className={btnGold}>Ajouter {imp.lines.filter((l) => l.keep).length} produits</button>
              <button onClick={() => setImp(null)} className={btnLine}>Annuler</button>
            </div>
          </div>
        )}
        {data.warning && <p className="text-xs text-muted mt-2">{data.warning}</p>}
      </div>

      <div className="rounded-xl overflow-hidden bg-[#f7f5f0] text-[#22201a]">
        <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 bg-[#e9e6dd] border-b border-[#d4d0c4] text-xs">
          <span className="font-semibold">Inventaire du {new Date().toLocaleDateString("fr-FR")}</span>
          <span className="text-[#5c5a52]">· saisis les quantités directement dans les cases jaunes</span>
          <button onClick={() => exportXlsx()} className="ml-auto rounded-md border border-[#c9c4b6] bg-white px-3 min-h-8">Télécharger en Excel</button>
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

      <section className="rounded-xl border border-line p-4 flex flex-col gap-3" aria-labelledby="inv-saved">
        <h3 id="inv-saved" className="text-sm font-semibold">Inventaires enregistrés</h3>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted">Date de l&apos;inventaire
            <input type="date" value={filledDate} onChange={(e) => setFilledDate(e.target.value)} className={input} />
          </label>
          <input ref={filledRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importFilled(f); e.target.value = ""; }} />
          <button onClick={() => filledRef.current?.click()} className={btnGold}>Déposer un inventaire rempli (Excel)</button>
          <span className="text-xs text-muted">Télécharge le tableau, remplis-le, puis redépose-le ici pour le garder.</span>
        </div>
        {data.history.length === 0 ? <p className="text-xs text-muted">Aucun inventaire enregistré pour l&apos;instant.</p> : (
          <ul className="flex flex-col">
            {data.history.map((h) => (
              <li key={h.date} className="flex flex-wrap items-center gap-2 py-2 border-t border-line text-sm">
                <span className="font-medium min-w-28">{new Date(h.date).toLocaleDateString("fr-FR")}</span>
                <span className="text-muted flex-1 min-w-48">{h.lines.length} produits · {eur(h.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0))} HT{h.file ? ` · ${h.file}` : ""}</span>
                <button className={btnLine} onClick={() => exportXlsx(h.lines, h.date.slice(0, 10))}>Télécharger</button>
                <button className={btnLine} onClick={() => reopen(h)}>Reprendre</button>
                <button className="text-xs text-muted hover:text-[var(--red)] min-h-11 px-2" onClick={() => removeInv(h)}>{confirmDel === h.date ? "Confirmer la suppression" : "Supprimer"}</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
