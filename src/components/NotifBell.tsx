"use client";
// La cloche : toutes les alertes du Hub au même endroit (signaux faibles, prix, contrats, caisse, bilans, expériences, journal).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useHub } from "./HubContext";

type Notif = { id: string; at: string; type: string; title: string; body: string; url: string; read: boolean };
const since = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `il y a ${Math.max(1, m)} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};

export default function NotifBell() {
  const hub = useHub();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ notifs: Notif[]; unread: number; labels: Record<string, string> } | null>(null);
  const [filter, setFilter] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const load = () => fetch("/api/notifs").then((r) => (r.ok ? r.json() : null)).then((d) => d && setData(d)).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 5 * 60_000); return () => clearInterval(t); }, [hub.refreshKey.notifs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const read = async (id?: string) => { await fetch("/api/notifs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id ? { id } : { all: true }) }); load(); };
  const unread = data?.unread ?? 0;
  const list = (data?.notifs ?? []).filter((n) => !filter || n.type === filter);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Notifications${unread ? ` (${unread} non lues)` : ""}`} className="relative size-11 rounded-lg border border-line-2 flex items-center justify-center text-ink-2 hover:text-ink">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        {unread > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-gold text-bg text-[11px] font-semibold flex items-center justify-center">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div className="fixed sm:absolute right-2 sm:right-0 left-2 sm:left-auto top-16 sm:top-12 z-50 sm:w-[420px] max-h-[75vh] flex flex-col rounded-2xl border border-line-2 bg-panel shadow-2xl">
          <div className="flex items-center gap-2 p-3 border-b border-line">
            <h2 className="text-sm font-semibold flex-1">Notifications</h2>
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrer par type" className="rounded-md bg-bg border border-line-2 px-2 py-1 text-xs">
              <option value="">Toutes</option>
              {Object.entries(data?.labels ?? {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {unread > 0 && <button onClick={() => read()} className="text-xs text-gold min-h-9 px-1">Tout marquer lu</button>}
          </div>
          <ul className="overflow-y-auto">
            {list.length === 0 && <li className="p-4 text-sm text-muted">Rien pour l&apos;instant.</li>}
            {list.map((n) => (
              <li key={n.id} className={`border-b border-line ${n.read ? "" : "bg-[#1f1d17]"}`}>
                <Link href={n.url || "/"} onClick={() => { if (!n.read) read(n.id); setOpen(false); }} className="block p-3 hover:bg-[#25221b]">
                  <div className="flex items-baseline gap-2">
                    {!n.read && <span className="size-2 rounded-full bg-gold shrink-0" aria-label="non lue" />}
                    <span className="text-sm font-medium flex-1">{n.title}</span>
                    <span className="text-[11px] text-muted whitespace-nowrap">{since(n.at)}</span>
                  </div>
                  <p className="text-xs text-ink-2 mt-1 whitespace-pre-line line-clamp-4">{n.body}</p>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/parametres" onClick={() => setOpen(false)} className="p-3 text-xs text-muted hover:text-ink border-t border-line">Choisir ce qui arrive aussi sur le téléphone ›</Link>
        </div>
      )}
    </div>
  );
}
