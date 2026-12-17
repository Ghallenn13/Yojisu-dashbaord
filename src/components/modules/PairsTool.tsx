"use client";
// Plats associés : ce qui se commande ensemble, et les idées de formules qui en découlent.
import { useEffect, useState } from "react";
import { getJson, input } from "../ui";

type Pair = { a: string; b: string; together: number; confAB: number; confBA: number; lift: number };
type Data = { from: string; to: string; orders: number; pairs: Pair[]; ideas: Pair[] };
const p0 = (x: number) => `${Math.round(x * 100)} %`;
const lift = (x: number) => `×${x.toFixed(1).replace(".", ",")}`;
const fr = (iso: string) => iso.split("-").reverse().join("/");

export default function PairsTool() {
  const [days, setDays] = useState(60);
  const [q, setQ] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { setData(null); setErr(""); getJson<Data>(`/api/labo?tool=pairs&days=${days}`).then(setData).catch((e) => setErr(e instanceof Error ? e.message : "Calcul impossible")); }, [days]);
  const shown = (data?.pairs ?? []).filter((p) => !q || `${p.a} ${p.b}`.toLowerCase().includes(q.toLowerCase())).slice(0, 25);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">Période
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={input}><option value={30}>30 jours</option><option value={60}>60 jours</option><option value={90}>90 jours</option></select>
        </label>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrer : ramen, gyoza…" aria-label="Filtrer par plat" className={input + " flex-1 min-w-56"} />
        {data && <span className="text-xs text-muted pb-3">{data.orders.toLocaleString("fr-FR")} tickets du {fr(data.from)} au {fr(data.to)}</span>}
      </div>
      {err && <p className="text-sm text-[var(--red)]" role="alert">{err}</p>}
      {!data ? <p className="text-xs text-muted">Lecture des tickets… (la première fois, ça peut prendre une minute)</p> : (
        <>
          {data.ideas.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Idées de formules</h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.ideas.map((p) => (
                  <div key={p.a + p.b} className="rounded-xl border border-[#5a4a24] bg-[#2a2416] p-3 text-sm text-[#E8DCC0]">
                    <div className="font-semibold">{p.a} + {p.b}</div>
                    <div className="text-xs mt-1">{p.together} tickets ensemble · {lift(p.lift)} plus souvent que le hasard · {p0(p.confAB)} des « {p.a} » prennent aussi « {p.b} »</div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-xs text-muted bg-panel">
                <th scope="col" className="text-left font-normal px-3 py-2" style={{ width: "40%" }}>Ensemble</th>
                <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "12%" }}>Tickets</th>
                <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "18%" }}>A avec B</th>
                <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "18%" }}>B avec A</th>
                <th scope="col" className="text-right font-normal px-3 py-2" style={{ width: "12%" }}>Affinité</th>
              </tr></thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.a + p.b} className="border-t border-line">
                    <th scope="row" className="text-left font-medium px-3 py-2">{p.a} <span className="text-muted">+</span> {p.b}</th>
                    <td className="text-right px-3 py-2">{p.together}</td>
                    <td className="text-right px-3 py-2">{p0(p.confAB)}</td>
                    <td className="text-right px-3 py-2">{p0(p.confBA)}</td>
                    <td className={`text-right px-3 py-2 ${p.lift >= 1.5 ? "text-gold font-semibold" : ""}`}>{lift(p.lift)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">« A avec B » : part des tickets avec A qui contiennent aussi B. Affinité ×2 : deux fois plus souvent ensemble que si les clients choisissaient au hasard.</p>
        </>
      )}
    </div>
  );
}
