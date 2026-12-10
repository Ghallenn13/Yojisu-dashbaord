"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MODULES } from "@/lib/modules";
import { useHub } from "./HubContext";
import ChatBar from "./ChatBar";
import AddBlockPanel from "./AddBlockPanel";

const GROUPS: Array<{ id: string; label: string }> = [
  { id: "pilotage", label: "Pilotage" },
  { id: "creation", label: "Création" },
  { id: "boutique", label: "Boutique" },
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
  const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  const href = (id: string) => (id === "accueil" ? "/" : `/${id}`);

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 md:px-7 py-3">
        <Link href="/" className="font-serif text-2xl font-bold text-gold">Yojis&apos;u</Link>
        <span className="hidden sm:inline text-[11px] tracking-[3px] text-muted">HUB</span>
        <h1 className="font-serif text-2xl font-semibold ml-2 md:ml-4 flex-1 min-w-40 first-letter:uppercase">{hub.page === "accueil" ? today : current?.label}</h1>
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
        {!hub.user.open && <button
          onClick={async () => { await fetch("/api/logout", { method: "POST" }); location.href = "/login"; }}
          className="size-9 rounded-full bg-line text-gold text-sm uppercase"
          aria-label={`Se déconnecter (${hub.user.id})`}
          title={`${hub.user.id} · se déconnecter`}
        >
          {hub.user.id[0]}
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

        <main className={`flex-1 min-w-0 p-3 md:p-6 pb-56 md:pb-40 ${hub.editing ? "editing" : ""}`}>{children}</main>
      </div>

      {/* Navigation téléphone */}
      <nav aria-label="Modules" className="md:hidden fixed bottom-0 inset-x-0 z-30 flex justify-around border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] text-[11px]">
        {mods.slice(0, 4).map((m) => (
          <Link key={m.id} href={href(m.id)} className={`py-3 px-2 min-w-14 text-center ${hub.page === m.id ? "text-gold font-semibold" : "text-muted"}`}>
            {m.label.split(" ")[0]}
          </Link>
        ))}
        <button onClick={() => setMenuOpen(true)} className="py-3 px-2 min-w-14 text-muted">Plus</button>
      </nav>
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setMenuOpen(false)}>
          <div className="absolute bottom-0 inset-x-0 rounded-t-2xl bg-panel p-4 grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
            {mods.map((m) => (
              <Link key={m.id} href={href(m.id)} onClick={() => setMenuOpen(false)} className="rounded-lg bg-bg px-3 py-3 text-sm">{m.label}</Link>
            ))}
          </div>
        </div>
      )}

      <ChatBar />
      {adding && <AddBlockPanel onClose={() => setAdding(false)} />}
    </div>
  );
}
