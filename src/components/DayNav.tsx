"use client";
// Navigation par jour sur l'accueil : ‹ jour › et un petit calendrier au clic sur la date.
import { useEffect, useRef, useState } from "react";
import { useHub } from "./HubContext";

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

export default function DayNav() {
  const hub = useHub();
  const todayIso = isoOf(new Date());
  const current = hub.viewDate ?? todayIso;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => { const d = fromIso(current); d.setDate(1); return d; });
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const go = (iso: string) => { hub.setViewDate(iso >= todayIso ? null : iso); setOpen(false); };
  const shift = (n: number) => { const d = fromIso(current); d.setDate(d.getDate() + n); go(isoOf(d)); };
  const label = fromIso(current).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", ...(current.slice(0, 4) !== todayIso.slice(0, 4) ? { year: "numeric" } : {}) });

  const first = new Date(month);
  const offset = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(first); d.setDate(1 - offset + i); return d; });

  return (
    <div ref={box} className="relative flex items-center gap-1 ml-2 md:ml-4 flex-1 min-w-40">
      <button onClick={() => shift(-1)} aria-label="Jour précédent" className="size-9 rounded-lg text-muted hover:text-ink hover:bg-line grid place-items-center text-lg">‹</button>
      <button
        onClick={() => { setMonth(() => { const d = fromIso(current); d.setDate(1); return d; }); setOpen(!open); }}
        aria-expanded={open}
        aria-label="Choisir le jour"
        className="font-serif text-2xl font-semibold first-letter:uppercase px-1 rounded-lg hover:bg-line"
      >
        {label}
      </button>
      <button onClick={() => shift(1)} disabled={current >= todayIso} aria-label="Jour suivant" className="size-9 rounded-lg text-muted hover:text-ink hover:bg-line grid place-items-center text-lg disabled:opacity-30 disabled:hover:bg-transparent">›</button>
      {hub.viewDate && (
        <button onClick={() => go(todayIso)} className="ml-1 rounded-full border border-gold text-gold text-xs px-3 py-1">Aujourd&apos;hui</button>
      )}

      {open && (
        <div role="dialog" aria-label="Calendrier" className="absolute top-12 left-0 z-40 w-72 rounded-xl border border-line-2 bg-panel-2 p-3 shadow-2xl">
          <div className="flex items-center justify-between mb-2">
            <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mois précédent" className="size-8 rounded-lg hover:bg-line">‹</button>
            <span className="text-sm font-semibold first-letter:uppercase">{month.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</span>
            <button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} disabled={isoOf(new Date(month.getFullYear(), month.getMonth() + 1, 1)) > todayIso} aria-label="Mois suivant" className="size-8 rounded-lg hover:bg-line disabled:opacity-30">›</button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-[10px] text-muted text-center mb-1">{["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((d) => {
              const k = isoOf(d);
              const inMonth = d.getMonth() === month.getMonth();
              const future = k > todayIso;
              const closed = d.getDay() === 0 || d.getDay() === 1;
              return (
                <button
                  key={k}
                  disabled={future}
                  onClick={() => go(k)}
                  className={`h-8 rounded-md text-xs ${k === current ? "bg-gold text-bg font-semibold" : k === todayIso ? "border border-gold text-gold" : "hover:bg-line"} ${!inMonth ? "opacity-30" : ""} ${closed && k !== current ? "text-[#6f6858]" : ""} disabled:opacity-20 disabled:hover:bg-transparent`}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-muted mt-2">Lundi et dimanche en gris : fermé.</p>
        </div>
      )}
    </div>
  );
}
