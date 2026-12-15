"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { btnGold, eur } from "../ui";
import { useHub } from "../HubContext";
import type { Label, LabelDraft, LabelType } from "@/lib/labels";

type InvoiceRef = { supplier: string; number: string; date: string; count: number };

const r1 = (x: number) => Math.round(x * 10) / 10;
const price = (l: Pick<Label, "ht" | "type" | "tva">) => r1(l.ht * (l.type === "alcool" ? 1.7 : 2.3) * (1 + l.tva / 100));
const frDate = (iso: string) => iso.split("-").reverse().join("/");
const cell = "w-full rounded bg-[#fff8e1] px-2 py-1.5";

export default function LabelsTool() {
  const hub = useHub();
  const [invoices, setInvoices] = useState<InvoiceRef[]>([]);
  const [supplier, setSupplier] = useState("");
  const [invoice, setInvoice] = useState("");
  const [draft, setDraft] = useState<LabelDraft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Factures disponibles + brouillon (aussi rechargé quand le chat prépare des étiquettes).
  useEffect(() => {
    fetch("/api/labels").then((r) => r.json()).then((d) => {
      setInvoices(d.invoices ?? []);
      if (d.draft) setDraft(d.draft);
      if (!supplier && d.invoices?.length) setSupplier(d.invoices[0].supplier);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.refreshKey.labels]);

  const suppliers = useMemo(() => [...new Set(invoices.map((i) => i.supplier))].sort((a, b) => a.localeCompare(b, "fr")), [invoices]);
  const ofSupplier = invoices.filter((i) => i.supplier === supplier);

  async function run(body: FormData | { supplier: string; invoice?: string }, label: string) {
    setBusy(label); setErr(null);
    try {
      const r = await fetch("/api/labels", body instanceof FormData
        ? { method: "POST", body }
        : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setDraft(d.draft);
    } catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(null); }
  }

  function update(next: LabelDraft) {
    setDraft(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      fetch("/api/labels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft: next }) });
    }, 700);
  }
  const set = (i: number, patch: Partial<Label>, reprice = false) => {
    if (!draft) return;
    update({ ...draft, labels: draft.labels.map((l, j) => {
      if (j !== i) return l;
      const n = { ...l, ...patch };
      return reprice ? { ...n, prix: price(n) } : n;
    }) });
  };

  const kept = draft?.labels.filter((l) => l.boutique) ?? [];

  // Bibliothèque des étiquettes déjà faites.
  type Lib = Label & { savedAt: string };
  const [q, setQ] = useState("");
  const [lib, setLib] = useState<{ results: Lib[]; history: Array<{ title: string; at: string; count: number; labels: Label[] }>; total: number } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => { fetch(`/api/labels/library?q=${encodeURIComponent(q)}`).then((r) => r.json()).then(setLib).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [q, hub.refreshKey.labels]);
  function addFromLib(ls: Label[], title?: string) {
    const clean = ls.map(({ ...l }) => { const x = l as Label & { savedAt?: string; score?: number }; delete x.savedAt; delete x.score; return { ...x, boutique: true }; });
    if (!draft || title) update({ title: title ?? "Étiquettes refaites", createdAt: new Date().toISOString(), labels: clean });
    else update({ ...draft, labels: [...draft.labels, ...clean] });
  }

  // Enregistre les dernières modifications avant de télécharger le fichier.
  async function download() {
    if (!draft) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    await fetch("/api/labels", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft }) });
    window.location.href = "/api/labels/xlsx";
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-line p-4 flex flex-col gap-3">
          <div className="text-sm font-semibold">Depuis une facture déjà traitée</div>
          <div className="flex flex-wrap gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted">Fournisseur
              <select value={supplier} onChange={(e) => { setSupplier(e.target.value); setInvoice(""); }} className="rounded-lg bg-bg border border-line-2 px-3 min-h-11 text-sm text-ink">
                {suppliers.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-48">Facture
              <select value={invoice} onChange={(e) => setInvoice(e.target.value)} className="rounded-lg bg-bg border border-line-2 px-3 min-h-11 text-sm text-ink">
                <option value="">La plus récente</option>
                {ofSupplier.map((i) => <option key={i.number} value={i.number}>{i.number} · {frDate(i.date)} · {i.count} lignes</option>)}
              </select>
            </label>
          </div>
          <button disabled={!supplier || !!busy} onClick={() => run({ supplier, invoice: invoice || undefined }, "invoice")} className={btnGold + " self-start disabled:opacity-50"}>
            {busy === "invoice" ? "Préparation…" : "Préparer les étiquettes"}
          </button>
          <p className="text-xs text-muted">Tu peux aussi demander au chat : « fais-moi les étiquettes de la dernière facture JFC ».</p>
        </div>
        <button onClick={() => ref.current?.click()} disabled={!!busy} className="rounded-xl border-2 border-dashed border-[#4a463c] p-5 text-sm text-gold font-semibold">
          {busy === "file" ? "Lecture de la facture…" : "Ou déposer une facture pas encore traitée (PDF ou photo)"}
        </button>
        <input ref={ref} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { const fd = new FormData(); fd.append("file", f); run(fd, "file"); } e.target.value = ""; }} />
      </div>
      {err && <div className="text-xs text-[var(--red)]">{err}</div>}

      <details className="rounded-xl border border-line p-4" open={!!q}>
        <summary className="cursor-pointer text-sm font-semibold">Étiquettes déjà faites{lib ? ` (${lib.total})` : ""}</summary>
        <div className="flex flex-col gap-3 mt-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher : curry bloc moyen hanabi, saké, bol…" aria-label="Chercher une étiquette déjà faite" className="rounded-lg bg-bg border border-line-2 px-3 min-h-11 text-sm text-ink" />
          {lib && lib.total === 0 && <p className="text-xs text-muted">Vide pour l&apos;instant : chaque étiquette téléchargée y sera gardée. Ensuite, demande au chat « fais-moi l&apos;étiquette du curry en bloc moyen Hanabi ».</p>}
          {lib && lib.results.length > 0 && (
            <ul className="flex flex-col">
              {lib.results.map((l, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 py-1.5 border-t border-line text-sm">
                  <span className="flex-1 min-w-56"><b>{l.nom}</b> {l.sous1} {l.marque && <span className="text-muted">· {l.marque}</span>} {l.contenance ? <span className="text-muted">· {l.contenance} {l.unite}</span> : null}</span>
                  <span className="text-muted text-xs">{eur(l.prix)} · {new Date(l.savedAt).toLocaleDateString("fr-FR")}</span>
                  <button onClick={() => addFromLib([l])} className="rounded-lg border border-line-2 px-3 min-h-10 text-sm text-ink-2 hover:text-ink">Ajouter</button>
                </li>
              ))}
            </ul>
          )}
          {lib && !q && lib.history.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Derniers tirages</span>
              {lib.history.map((h) => (
                <div key={h.at} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1 min-w-56">{h.title} <span className="text-muted">· {new Date(h.at).toLocaleDateString("fr-FR")} · {h.count} étiquettes</span></span>
                  <button onClick={() => addFromLib(h.labels, h.title)} className="rounded-lg border border-line-2 px-3 min-h-10 text-sm text-ink-2 hover:text-ink">Reprendre</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {draft && (
        <>
          <div className="flex flex-wrap items-baseline gap-3">
            <h3 className="font-serif text-lg">{draft.title}</h3>
            <span className="text-xs text-muted">{kept.length} étiquette{kept.length > 1 ? "s" : ""} sur {draft.labels.length} lignes · décoche ce qui ne va pas en boutique</span>
          </div>
          <p className="text-xs text-muted">Prix = HT à l&apos;unité × 2,3 + TVA (alcools × 1,7), arrondi au dixième. Toutes les cases sont modifiables ; le prix se recalcule si tu changes l&apos;achat HT, le type ou la TVA.</p>
          <div className="overflow-auto rounded-lg">
            <table className="sheet w-full min-w-[1100px] text-sm">
              <thead>
                <tr>
                  <th scope="col" className="w-10">Bout.</th>
                  <th scope="col" className="text-left">Nom</th>
                  <th scope="col" className="text-left">Sous-titre</th>
                  <th scope="col" className="text-left">Degré / 2e ligne</th>
                  <th scope="col" className="text-left">Marque</th>
                  <th scope="col" className="text-right w-24">Contenance</th>
                  <th scope="col" className="text-left w-16">Unité</th>
                  <th scope="col" className="text-left w-28">Type</th>
                  <th scope="col" className="text-right w-24">Achat HT</th>
                  <th scope="col" className="text-right w-24">Prix TTC</th>
                </tr>
              </thead>
              <tbody>
                {draft.labels.map((l, i) => (
                  <tr key={i} className={l.boutique ? "" : "opacity-45"} title={l.source}>
                    <td className="text-center"><input type="checkbox" aria-label={`Garder ${l.nom}`} checked={l.boutique} onChange={(e) => set(i, { boutique: e.target.checked })} className="size-5 accent-[#D2AE5C]" /></td>
                    <td className="!p-1"><input aria-label="Nom" value={l.nom} onChange={(e) => set(i, { nom: e.target.value.toUpperCase() })} className={cell} /></td>
                    <td className="!p-1"><input aria-label="Sous-titre" value={l.sous1} onChange={(e) => set(i, { sous1: e.target.value })} className={cell} /></td>
                    <td className="!p-1"><input aria-label="Degré ou 2e ligne" value={l.sous2} onChange={(e) => set(i, { sous2: e.target.value })} className={cell} /></td>
                    <td className="!p-1"><input aria-label="Marque" value={l.marque} onChange={(e) => set(i, { marque: e.target.value.toUpperCase() })} className={cell} /></td>
                    <td className="!p-1"><input aria-label="Contenance" inputMode="decimal" value={l.contenance ?? ""} onChange={(e) => set(i, { contenance: e.target.value === "" ? null : Number(e.target.value.replace(",", ".")) || null })} className={cell + " text-right"} /></td>
                    <td className="!p-1"><select aria-label="Unité" value={l.unite} onChange={(e) => set(i, { unite: e.target.value as Label["unite"] })} className={cell}><option>L</option><option>KG</option></select></td>
                    <td className="!p-1"><select aria-label="Type" value={l.type} onChange={(e) => { const t = e.target.value as LabelType; set(i, { type: t, tva: t === "epicerie" ? 5.5 : 20 }, true); }} className={cell}><option value="epicerie">épicerie</option><option value="alcool">alcool</option><option value="vaisselle">vaisselle</option></select></td>
                    <td className="!p-1"><input aria-label="Achat HT" inputMode="decimal" value={l.ht} onChange={(e) => set(i, { ht: Number(e.target.value.replace(",", ".")) || 0 }, true)} className={cell + " text-right"} /></td>
                    <td className="!p-1"><input aria-label="Prix TTC" inputMode="decimal" value={l.prix} onChange={(e) => set(i, { prix: Number(e.target.value.replace(",", ".")) || 0 })} className={cell + " text-right font-semibold"} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button disabled={!kept.length} onClick={download} className={btnGold + " disabled:opacity-50"}>Télécharger les étiquettes ({kept.length})</button>
            <span className="text-xs text-muted">Fichier Excel au format de ton modèle, 6 étiquettes par bande, prêt à imprimer. Total vente : {eur(kept.reduce((s, l) => s + l.prix, 0))}</span>
          </div>
        </>
      )}
    </div>
  );
}
