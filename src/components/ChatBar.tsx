"use client";
// Barre de chat en bas de chaque page. Elle connaît l'onglet affiché
// et peut changer d'onglet toute seule si on parle d'autre chose.
import { useEffect, useRef, useState } from "react";
import { MODULES } from "@/lib/modules";
import { useHub } from "./HubContext";

type Msg = { role: "user" | "assistant"; content: string };

export default function ChatBar() {
  const hub = useHub();
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switched, setSwitched] = useState<{ from: string; to: string } | null>(null);
  const label = (id: string) => MODULES.find((m) => m.id === id)?.label ?? id;
  const scroller = useRef<HTMLDivElement>(null);
  // Toujours afficher le dernier message.
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [msgs, busy, open]);
  // Échap réduit la conversation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: text }];
    setMsgs(next);
    setInput("");
    setOpen(true);
    setBusy(true);
    const from = hub.page;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: hub.page, messages: next, blocks: hub.blocks }),
      });
      const data = await res.json();
      if (data.actions?.length) hub.applyActions(data.actions);
      if (data.page && data.page !== from) setSwitched({ from, to: data.page });
      setMsgs([...next, { role: "assistant", content: data.reply || data.error || "…" }]);
    } catch {
      setMsgs([...next, { role: "assistant", content: "Connexion impossible, réessaie." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed z-30 left-1/2 -translate-x-1/2 md:ml-28 bottom-16 md:bottom-6 w-[min(780px,calc(100%-24px))] flex flex-col gap-2">
      {switched && (
        <div className="flex items-center gap-3 rounded-xl border border-[#4a3f27] bg-gold-soft px-4 py-2.5 text-sm">
          <span className="flex-1">Tu parlais de « {label(switched.to)} » depuis {label(switched.from)} : je t&apos;ai amené ici et je continue.</span>
          <button className="text-gold text-xs whitespace-nowrap" onClick={() => { hub.applyActions([{ type: "navigate", page: switched.from }]); setSwitched(null); }}>
            Revenir
          </button>
          <button className="text-muted text-xs" aria-label="Fermer" onClick={() => setSwitched(null)}>×</button>
        </div>
      )}

      {open && msgs.length > 0 && (
        <div className="max-h-[45dvh] flex flex-col rounded-2xl border border-line-2 bg-panel-2 shadow-2xl overflow-hidden">
          {/* En-tête fixe : « Réduire » reste visible même en bas d'une longue conversation */}
          <div className="flex justify-between items-center px-4 py-2 border-b border-line shrink-0">
            <span className="text-xs text-muted">Assistant Yojis&apos;u</span>
            <div className="flex items-center gap-3">
              <button className="text-xs text-muted hover:text-ink" onClick={() => { setMsgs([]); setSwitched(null); }}>Effacer</button>
              <button className="text-xs text-gold font-semibold flex items-center gap-1" onClick={() => setOpen(false)} aria-label="Réduire la conversation">Réduire ▾</button>
            </div>
          </div>
          <div ref={scroller} className="overflow-y-auto p-4 flex flex-col gap-3">
            {msgs.map((m, i) => (
              <div
                key={i}
                className={`text-sm leading-relaxed whitespace-pre-wrap rounded-2xl px-4 py-2.5 max-w-[88%] ${m.role === "user" ? "self-end bg-gold text-bg rounded-br-sm" : "self-start bg-panel border border-line rounded-bl-sm"}`}
              >
                {m.content}
              </div>
            ))}
            {busy && <div className="text-xs text-muted">L&apos;assistant réfléchit…</div>}
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="flex items-center gap-2 rounded-2xl border border-line-2 bg-panel-2 py-2 pl-3 pr-2 shadow-2xl"
      >
        <span className="hidden sm:inline shrink-0 rounded-full border border-[#4a3f27] bg-gold-soft px-2.5 py-1 text-[11px] text-gold">
          Contexte : {label(hub.page)}
        </span>
        <label htmlFor="chat-input" className="sr-only">Demander à l&apos;assistant</label>
        <input
          id="chat-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => msgs.length && setOpen(true)}
          placeholder="Demande, ou « ajoute un bloc… »"
          className="flex-1 min-w-0 bg-transparent text-sm outline-none min-h-11"
        />
        {msgs.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-label={open ? "Réduire la conversation" : "Afficher la conversation"}
            title={open ? "Réduire la conversation" : "Afficher la conversation"}
            className="shrink-0 size-11 rounded-xl border border-line-2 text-muted hover:text-ink grid place-items-center"
          >
            {open ? "▾" : "▴"}
          </button>
        )}
        <button disabled={busy || !input.trim()} className="rounded-xl bg-gold text-bg font-semibold px-4 min-h-11 text-sm">
          Envoyer
        </button>
      </form>
    </div>
  );
}
