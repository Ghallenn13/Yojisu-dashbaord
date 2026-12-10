"use client";
// Export comptable mensuel : un clic, un fichier Excel pour le comptable.
import { useMemo, useState } from "react";
import { btnGold } from "../ui";

export default function AccountingExport() {
  const months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 13 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      return { value, label: d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) + (i === 0 ? " (en cours)" : "") };
    });
  }, []);
  const [month, setMonth] = useState(months[1].value); // par défaut : le mois dernier
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function download() {
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/accounting?month=${month}`);
      if (!r.ok) throw new Error(await r.text());
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Export comptable Yojisu ${month}.xlsx`;
      a.click();
    } catch (e) { setErr(e instanceof Error ? e.message : "Export impossible"); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted">Mois
          <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-lg bg-bg border border-line-2 px-3 min-h-11 text-sm text-ink first-letter:uppercase">
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </label>
        <button onClick={download} disabled={busy} className={btnGold + " disabled:opacity-60"}>{busy ? "Préparation…" : "Télécharger l'Excel"}</button>
      </div>
      <p className="text-xs text-muted leading-relaxed">
        Du 1er au dernier jour du mois : nombre de ventes, couverts, CA TTC et HT, TVA par taux, modes de règlement, ventes sur place / à emporter,
        CA par catégorie, détail jour par jour et contrôle avec les clôtures Z. Sans le détail des tickets.
        {busy && " La première fois pour un mois, la préparation peut prendre une minute."}
      </p>
      {err && <div className="text-xs text-[var(--red)]">{err}</div>}
    </div>
  );
}
