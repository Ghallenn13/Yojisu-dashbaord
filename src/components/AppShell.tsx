"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MODULES } from "@/lib/modules";
import { useHub } from "./HubContext";
import ChatBar from "./ChatBar";
import DayNav from "./DayNav";
import AddBlockPanel from "./AddBlockPanel";
import NotifBell from "./NotifBell";

const GROUPS: Array<{ id: string; label: string }> = [
  { id: "pilotage", label: "Pilotage" },
  { id: "outils", label: "Outils" },
  { id: "labo", label: "Labo" },
  { id: "systeme", label: "" },
];

function visibleFor(role: string, id: string) {
  if (role === "comptable") return ["accueil", "ventes", "achats", "stocks"].includes(id);
  if (role === "direction") return id !== "parametres";
  return true;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const hub = useHub();
  const [adding, setAdding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const mods = MODULES.filter((m) => visibleFor(hub.user.role, m.id));
  const current = MODULES.find((m) => m.id === hub.page);

  // Échap ferme le menu téléphone.
  useEffect(() => {
    if (!menuOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menuOpen]);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  const href = (id: string) => (id === "accueil" ? "/" : `/${id}`);

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 md:px-7 py-3">
        <button onClick={() => setMenuOpen(true)} aria-label="Ouvrir le menu" aria-expanded={menuOpen} className="md:hidden size-11 -ml-2 rounded-lg grid place-items-center text-ink hover:bg-line">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
        <Link href="/" className="font-serif text-2xl font-bold text-gold">Yojis&apos;u</Link>
        <span className="hidden sm:inline text-[11px] tracking-[3px] text-muted">HUB</span>
        {hub.page === "accueil"
          ? <DayNav />
          : <h1 className="font-serif text-2xl font-semibold ml-2 md:ml-4 flex-1 min-w-40 first-letter:uppercase">{current?.label}</h1>}
        {hub.page === "accueil" && !hub.editing && (
          <button
            onClick={() => { hub.refreshData(); setRefreshedAt(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })); }}
            className="rounded-lg border border-line-2 px-3 min-h-11 text-sm flex items-center gap-2"
            title={refreshedAt ? `Actualisé à ${refreshedAt}` : "Relire la caisse et les factures"}
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
            <span>Actualiser</span>
            {refreshedAt && <span className="hidden sm:inline text-muted text-xs">{refreshedAt}</span>}
          </button>
        )}
        {hub.editing && (
          <>
            <button onClick={() => hub.undo()} className="rounded-lg border border-line-2 px-3 min-h-11 text-sm">Annuler</button>
            <button onClick={() => setAdding(true)} className="rounded-lg border border-gold text-gold px-3 min-h-11 text-sm">+ Bloc</button>
          </>
        )}
        <button
          onClick={() => hub.setEditing(!hub.editing)}
          className={`rounded-lg px-4 min-h-11 text-sm font-semibold ${hub.editing ? "bg-gold text-bg" : "border border-line-2 text-ink font-normal"}`}
        >
          {hub.editing ? "Terminer" : "Modifier la page"}
        </button>
        <NotifBell />
        {!hub.user.open && <button
          onClick={async () => { await fetch("/api/logout", { method: "POST" }); location.href = "/login"; }}
          className="size-9 rounded-full bg-line text-gold text-sm uppercase"
          aria-label="Verrouiller le hub (se déconnecter)"
          title="Verrouiller le hub"
        >
          <svg viewBox="0 0 24 24" className="size-4 mx-auto" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
        </button>}
      </header>

      <div className="flex-1 flex">
        <nav aria-label="Modules" className="hidden md:flex w-56 shrink-0 flex-col gap-0.5 border-r border-line p-4 text-sm">
          {GROUPS.map((g) => {
            const items = mods.filter((m) => m.group === g.id);
            if (!items.length) return null;
            return (
              <div key={g.id} className="flex flex-col gap-0.5 mb-2">
                {g.label && <div className="px-3 pb-1 pt-2 text-[11px] tracking-widest text-muted">{g.label.toUpperCase()}</div>}
                {items.map((m) => (
                  <Link
                    key={m.id}
                    href={href(m.id)}
                    aria-current={hub.page === m.id ? "page" : undefined}
                    className={`rounded-lg px-3 py-2.5 ${hub.page === m.id ? "bg-gold text-bg font-semibold" : "text-ink-2 hover:text-gold"}`}
                  >
                    {m.label}
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>

        <main className={`flex-1 min-w-0 p-3 md:p-6 pb-40 ${hub.editing ? "editing" : ""}`}>{children}</main>
      </div>

      {/* Navigation téléphone : menu latéral qui s'ouvre avec le bouton ☰ */}
      <div className={`md:hidden fixed inset-0 z-50 transition ${menuOpen ? "visible" : "invisible"}`} aria-hidden={!menuOpen}>
        <div className={`absolute inset-0 bg-black/60 transition-opacity ${menuOpen ? "opacity-100" : "opacity-0"}`} onClick={() => setMenuOpen(false)} />
        <nav
          aria-label="Modules"
          className={`absolute inset-y-0 left-0 w-[min(300px,85vw)] bg-panel border-r border-line flex flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)] transition-transform duration-200 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex items-center justify-between px-4 py-4 border-b border-line">
            <span className="font-serif text-2xl font-bold text-gold">Yojis&apos;u <span className="text-[11px] tracking-[3px] text-muted font-sans font-normal">HUB</span></span>
            <button onClick={() => setMenuOpen(false)} aria-label="Fermer le menu" className="size-11 rounded-lg grid place-items-center text-muted hover:bg-line text-xl">×</button>
          </div>
          <div className="p-3 flex flex-col">
            {GROUPS.map((g) => {
              const items = mods.filter((m) => m.group === g.id);
              if (!items.length) return null;
              return (
                <div key={g.id} className="flex flex-col gap-0.5 mb-2">
                  {g.label && <div className="px-3 pb-1 pt-2 text-[11px] tracking-widest text-muted">{g.label.toUpperCase()}</div>}
                  {items.map((m) => (
                    <Link
                      key={m.id}
                      href={href(m.id)}
                      onClick={() => setMenuOpen(false)}
                      aria-current={hub.page === m.id ? "page" : undefined}
                      className={`rounded-lg px-3 py-3 text-base ${hub.page === m.id ? "bg-gold text-bg font-semibold" : "text-ink-2 active:bg-line"}`}
                    >
                      {m.label}
                    </Link>
                  ))}
                </div>
              );
            })}
          </div>
        </nav>
      </div>

      <ChatBar />
      {adding && <AddBlockPanel onClose={() => setAdding(false)} />}
    </div>
  );
}
