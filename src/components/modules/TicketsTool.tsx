"use client";
import { useEffect, useState } from "react";
import { btnGold, getJson, sendJson } from "../ui";
import { useHub } from "../HubContext";
import type { Ticket } from "@/lib/connectors/zelty";
import type { Company } from "@/lib/company";
import { ticketHtml } from "@/lib/ticketPrint";

const input = "rounded-lg border border-line bg-transparent px-3 py-2 text-sm min-h-11";
const btnLine = "rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:text-ink min-h-11";
const eur = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const MODE: Record<string, string> = { eat_in: "Sur place", takeaway: "À emporter", delivery: "Livraison" };
const parisDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

export default function TicketsTool() {
  const hub = useHub();
  const [date, setDate] = useState(parisDay());
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ exact: boolean; tickets: Ticket[] } | null>(null);
  const [err, setErr] = useState("");
  const [company, setCompany] = useState<Company | null>(null);
  const [label, setLabel] = useState("Prestation de restauration");
  const [customer, setCustomer] = useState("");
  const [editHead, setEditHead] = useState(false);

  async function search(d = date, a = amount) {
    setBusy(true); setErr(""); setRes(null);
    try {
      const r = await getJson<{ exact: boolean; tickets: Ticket[]; company: Company }>(`/api/tickets?date=${d}&amount=${encodeURIComponent(a.replace(",", "."))}`);
      setRes(r); setCompany(r.company);
    } catch (e) { setErr(e instanceof Error ? e.message : "Recherche impossible"); }
    finally { setBusy(false); }
  }

  // Au chargement, et quand le chat lance une recherche (« ressors le ticket de 45,60 € du 11/12 »).
  useEffect(() => {
    getJson<{ company: Company; last: { date: string; amount: number } | null }>("/api/tickets").then((r) => {
      setCompany(r.company);
      if (r.last && hub.refreshKey.tickets) {
        const a = String(r.last.amount).replace(".", ",");
        setDate(r.last.date); setAmount(a); search(r.last.date, a);
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.refreshKey.tickets]);

  function open(t: Ticket, detailed: boolean) {
    if (!company) return;
    const w = window.open("", "_blank");
    if (!w) { setErr("Le navigateur a bloqué la fenêtre : autorise les fenêtres pour le Hub."); return; }
    w.document.open(); w.document.write(ticketHtml(t, company, { detailed, label, customer })); w.document.close();
  }

  // PDF au format ticket de caisse, enregistré directement (ordi : Téléchargements ; iPhone : Partager › Enregistrer dans Fichiers).
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  async function downloadPdf(t: Ticket, detailed: boolean) {
    setPdfBusy(`${t.id}-${detailed}`); setErr("");
    try {
      const r = await fetch("/api/tickets/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticket: t, options: { detailed, label, customer } }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "PDF impossible");
      const blob = await r.blob();
      const d = new Date(t.createdAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }).replace(/\//g, "-");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Ticket ${t.ref} du ${d}${detailed ? "" : " sans détail"}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (e) { setErr(e instanceof Error ? e.message : "PDF impossible"); }
    finally { setPdfBusy(null); }
  }

  async function saveHead() {
    if (!company) return;
    const r = await sendJson<{ company: Company }>("/api/tickets", "PUT", company);
    setCompany(r.company); setEditHead(false);
  }

  const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap gap-3 items-end" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <label className="flex flex-col gap-1 text-xs text-muted">Date du ticket
          <input type="date" value={date} max={parisDay()} onChange={(e) => setDate(e.target.value)} className={input} required />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Montant TTC
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="ex. 56,80" className={input + " w-32"} required />
        </label>
        <button type="submit" className={btnGold} disabled={busy || !amount}>{busy ? "Recherche…" : "Retrouver le ticket"}</button>
      </form>

      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Libellé du ticket sans détail
          <input value={label} onChange={(e) => setLabel(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted flex-1 min-w-56">Au nom de (facultatif)
          <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="ex. Société Dupont" className={input} />
        </label>
      </div>

      {err && <p className="text-sm text-[var(--red)]" role="alert">{err}</p>}
      {res && (
        res.tickets.length === 0 ? (
          <p className="text-sm text-muted">Aucun ticket de ce montant (ni à 2 € près) ce jour-là. Vérifie la date.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {!res.exact && <p className="text-xs text-[#E6C77E]">Pas de ticket à ce montant exact : voici les plus proches.</p>}
            {res.tickets.map((t) => (
              <div key={t.id} className="rounded-xl border border-line p-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-56">
                  <div className="text-sm font-semibold">{eur(t.ttc)} · {time(t.createdAt)} · n° {t.ref}</div>
                  <div className="text-xs text-muted">
                    {MODE[t.mode] ?? t.mode}{t.seats ? ` · ${t.seats} couvert${t.seats > 1 ? "s" : ""}` : ""} · {t.payments.map((p) => p.method).join(" + ") || "paiement non renseigné"}
                    <br />{t.lines.slice(0, 4).map((l) => `${l.qty} × ${l.name}`).join(", ")}{t.lines.length > 4 ? "…" : ""}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap gap-2">
                    <button className={btnGold} onClick={() => open(t, true)}>Ticket détaillé</button>
                    <button className={btnLine} onClick={() => downloadPdf(t, true)} disabled={!!pdfBusy}>{pdfBusy === `${t.id}-true` ? "PDF…" : "PDF détaillé"}</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className={btnLine} onClick={() => open(t, false)}>Sans détail</button>
                    <button className={btnLine} onClick={() => downloadPdf(t, false)} disabled={!!pdfBusy}>{pdfBusy === `${t.id}-false` ? "PDF…" : "PDF sans détail"}</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {company && (
        <details className="text-sm" open={editHead} onToggle={(e) => setEditHead((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-xs text-muted">En-tête des tickets : {company.legal}{company.siret ? ` · SIRET ${company.siret}` : " · SIRET à compléter"}</summary>
          <div className="grid sm:grid-cols-2 gap-2 mt-2">
            {([["name", "Enseigne"], ["legal", "Raison sociale"], ["address", "Adresse"], ["phone", "Téléphone"], ["siret", "SIRET"], ["tva", "N° TVA intracom."], ["footer", "Message de bas de ticket"]] as Array<[keyof Company, string]>).map(([k, l]) => (
              <label key={k} className="flex flex-col gap-1 text-xs text-muted">{l}
                <input value={company[k]} onChange={(e) => setCompany({ ...company, [k]: e.target.value })} className={input} />
              </label>
            ))}
          </div>
          <button className={btnGold + " mt-2"} onClick={saveHead}>Enregistrer l&apos;en-tête</button>
        </details>
      )}
    </div>
  );
}
