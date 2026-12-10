"use client";
import { useRef, useState } from "react";

const STEPS = [
  ["1 · Drive", "Envoi dans le dossier « A traiter »"],
  ["2 · Scripts", "Lecture et renommage fournisseur_JJ/MM/AA_TYPE_NUMERO"],
  ["3 · Classement", "Dossier du mois, puis du fournisseur"],
  ["4 · Rapprochement", "Facture ↔ BL, prix relevés"],
];

export default function InvoiceDrop() {
  const [over, setOver] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setStatus(null);
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    try {
      const r = await fetch("/api/drive/upload", { method: "POST", body: fd });
      const d = await r.json();
      setStatus(r.ok ? `${d.uploaded.length} fichier(s) envoyé(s) dans « A traiter ». Tes scripts s'en occupent au prochain passage.` : d.error);
    } catch {
      setStatus("Envoi impossible, réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-3 h-full">
      <button
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
        className={`flex-1 min-w-60 rounded-xl border-2 border-dashed p-5 text-center ${over ? "border-gold bg-gold-soft" : "border-[#4a463c]"}`}
      >
        <div className="text-sm font-semibold text-gold">{busy ? "Envoi…" : "Glisse une facture ou un BL ici"}</div>
        <div className="text-xs text-muted mt-1">PDF, photo ou scan · ou clique pour choisir</div>
        {status && <div className="text-xs text-ink-2 mt-3">{status}</div>}
      </button>
      <input ref={inputRef} type="file" multiple accept="application/pdf,image/*" capture="environment" className="hidden" onChange={(e) => upload(e.target.files)} />
      <div className="flex-[3] min-w-80 grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        {STEPS.map(([t, d]) => (
          <div key={t} className="rounded-lg bg-bg p-3"><div className="text-gold font-semibold">{t}</div><div className="text-ink-2 mt-1 leading-snug">{d}</div></div>
        ))}
      </div>
    </div>
  );
}
