"use client";
// Ingénierie de la carte : popularité × marge, quatre groupes (méthode Kasavana-Smith).
import { useEffect, useState } from "react";
import Link from "next/link";
import { getJson, input } from "../ui";

type Row = { dish: string; qty: number; mix: number; price: number; margin: number | null; ratio: number | null; cls: "star" | "cheval" | "enigme" | "poids-mort" | "a-chiffrer" };
type Data = { rows: Row[]; popularityLine: number; marginLine: number | null; from: string; to: string };
const CLS = {
  star: { label: "Stars", color: "#D2AE5C", tip: "Populaires et rentables : à garder bien en vue, ne pas toucher à la recette." },
  cheval: { label: "Chevaux de trait", color: "#6f9fd8", tip: "Se vendent bien mais rapportent peu : revoir le prix ou le coût (portion, fournisseur)." },
  enigme: { label: "Énigmes", color: "#a483d8", tip: "Rentables mais peu vendues : mieux les mettre en avant (carte, conseil en salle, photo)." },
  "poids-mort": { label: "Poids morts", color: "#e0614a", tip: "Peu vendus et peu rentables : à retravailler ou à retirer." },
  "a-chiffrer": { label: "À chiffrer", color: "#8C8574", tip: "Pas encore de fiche technique complète : la marge est inconnue." },
} as const;
const e2 = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const fr = (iso: string) => iso.split("-").reverse().join("/");

export default function MenuEngTool() {
  const [cat, setCat] = useState("plats");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { setData(null); getJson<Data>(`/api/labo?tool=menu&cat=${cat}&days=${days}`).then(setData).catch((e) => setErr(e instanceof Error ? e.message : "Calcul impossible")); }, [cat, days]);

  const known = data?.rows.filter((r) => r.margin !== null) ?? [];
  const W = 640, H = 340, P = 40;
  const maxMix = Math.max(0.05, ...known.map((r) => r.mix)) * 1.1, margins = known.map((r) => r.margin as number);
  const minM = Math.min(0, ...margins), maxM = Math.max(1, ...margins) * 1.1;
  const x = (m: number) => P + (m / maxMix) * (W - 2 * P), y = (v: number) => H - P - ((v - minM) / (maxM - minM)) * (H - 2 * P);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-end">
        <label className="flex flex-col gap-1 text-xs text-muted">Catégorie
          <select value={cat} onChange={(e) => setCat(e.target.value)} className={input}><option value="plats">Plats</option><option value="entrees">Entrées</option><option value="desserts">Desserts</option><option value="boissons">Boissons</option></select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Période
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={input}><option value={30}>30 jours</option><option value={90}>90 jours</option></select>
        </label>
        {data && <span className="text-xs text-muted pb-3">Ventes du {fr(data.from)} au {fr(data.to)} · marge = prix HT sur place − coût matière</span>}
      </div>
      {err && <p className="text-sm text-[var(--red)]" role="alert">{err}</p>}
      {!data ? <p className="text-xs text-muted">Calcul…</p> : (
        <>
          {known.length >= 2 ? (
            <figure className="rounded-xl border border-line p-2 overflow-x-auto">
              <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[560px]" role="img" aria-label="Plats placés selon leur popularité et leur marge">
                <line x1={x(data.popularityLine)} x2={x(data.popularityLine)} y1={P / 2} y2={H - P} stroke="#4a463c" strokeDasharray="4 4" />
                {data.marginLine !== null && <line x1={P} x2={W - P / 2} y1={y(data.marginLine)} y2={y(data.marginLine)} stroke="#4a463c" strokeDasharray="4 4" />}
                <text x={W - P} y={P / 2 + 10} textAnchor="end" fontSize="11" fill="#D2AE5C">Stars</text>
                <text x={P + 4} y={P / 2 + 10} fontSize="11" fill="#a483d8">Énigmes</text>
                <text x={W - P} y={H - P - 6} textAnchor="end" fontSize="11" fill="#6f9fd8">Chevaux de trait</text>
                <text x={P + 4} y={H - P - 6} fontSize="11" fill="#e0614a">Poids morts</text>
                <text x={W / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#A39C8B">Popularité (part des ventes) →</text>
                <text x={12} y={H / 2} fontSize="11" fill="#A39C8B" transform={`rotate(-90 12 ${H / 2})`} textAnchor="middle">Marge par portion →</text>
                {known.map((r) => (
                  <g key={r.dish}>
                    <circle cx={x(r.mix)} cy={y(r.margin as number)} r={6} fill={CLS[r.cls].color}><title>{`${r.dish} : ${r.qty} vendus, marge ${e2(r.margin as number)}`}</title></circle>
                    <text x={x(r.mix) + 9} y={y(r.margin as number) + 4} fontSize="10" fill="#ECE8DD">{r.dish}</text>
                  </g>
                ))}
              </svg>
            </figure>
          ) : (
            <p className="rounded-xl border border-[#5a4a24] bg-[#2a2416] p-3 text-sm text-[#E8DCC0]">Il faut au moins 2 plats avec une fiche technique complète pour dessiner la carte. <Link href="/recettes" className="underline">Compléter les fiches</Link></p>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            {(Object.keys(CLS) as Array<keyof typeof CLS>).map((k) => {
              const list = data.rows.filter((r) => r.cls === k);
              if (!list.length) return null;
              return (
                <section key={k} className="rounded-xl border border-line p-3 flex flex-col gap-2">
                  <h3 className="text-sm font-semibold flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: CLS[k].color }} />{CLS[k].label} <span className="text-muted font-normal">({list.length})</span></h3>
                  <p className="text-xs text-ink-2">{CLS[k].tip}</p>
                  <ul className="text-sm">
                    {list.slice(0, 12).map((r) => <li key={r.dish} className="flex justify-between gap-2 py-0.5 border-t border-line"><span>{r.dish}</span><span className="text-muted text-xs whitespace-nowrap">{r.qty} vendus · {(r.mix * 100).toFixed(1).replace(".", ",")} %{r.margin !== null ? ` · ${e2(r.margin)}` : ""}</span></li>)}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
