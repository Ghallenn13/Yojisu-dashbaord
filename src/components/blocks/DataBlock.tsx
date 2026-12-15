"use client";
import { useEffect, useRef, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { supportsSort, type Block } from "@/lib/blocks";
import type { DataResult } from "@/lib/data/sources";
import { useHub } from "@/components/HubContext";

const GOLD = "#D2AE5C";
const PALETTE = ["#D2AE5C", "#8C7A4E", "#E0614A", "#A8C79A", "#5A5446", "#A9C4E8"];
// Mémoire des réponses déjà reçues : changer de tri, de jour ou revenir sur une page est instantané.
const memo = new Map<string, { at: number; data: DataResult }>();
const FRESH_MS = 60_000;
async function load(url: string): Promise<DataResult> {
  const r = await fetch(url);
  const d = (await r.json()) as DataResult;
  memo.set(url.replace(/&fresh=1&t=\d+/, ""), { at: Date.now(), data: d });
  return d;
}

const fmt = (n: number, unit: string) => `${n.toLocaleString("fr-FR")}${unit ? ` ${unit}` : ""}`;

export default function DataBlock({ block, onLoading }: { block: Block; onLoading?: (loading: boolean) => void }) {
  const [data, setData] = useState<DataResult | null>(null);
  const [loading, setLoading] = useState(false);
  // L'icône de chargement est affichée par le cadre du bloc, à droite de son nom.
  useEffect(() => { onLoading?.(loading || (!!block.source && !data)); }, [loading, data, block.source, onLoading]);
  const { dataTick, viewDate, page } = useHub();
  const date = page === "accueil" ? viewDate : null;
  const lastTick = useRef(dataTick);

  useEffect(() => {
    if (!block.source) return;
    let alive = true;
    const base = `/api/data?source=${encodeURIComponent(block.source)}${block.period ? `&days=${block.period}` : ""}${date ? `&date=${date}` : ""}`;
    const sortable = supportsSort(block.source);
    const url = base + (sortable ? `&by=${block.sortBy ?? (/[?&]by=qty/.test(block.source) ? "qty" : "ca")}` : "");
    const hit = memo.get(url);
    if (hit) setData(hit.data); // affichage immédiat de ce qu'on a déjà
    const forced = dataTick !== lastTick.current; // clic sur « Actualiser »
    lastTick.current = dataTick;
    // Après « Actualiser », on garde l'ancien chiffre affiché le temps de recevoir le nouveau.
    if (!hit || forced || Date.now() - hit.at > FRESH_MS) {
      setLoading(true);
      load(url + (forced ? `&fresh=1&t=${dataTick}` : ""))
        .then((d) => alive && setData(d))
        .catch(() => alive && !hit && setData({ kind: "empty", reason: "Erreur de chargement" }))
        .finally(() => alive && setLoading(false));
    } else setLoading(false);
    // Tops : prépare aussi l'autre tri pour que le bouton CA / Quantité soit instantané.
    if (sortable) {
      const other = base + `&by=${url.endsWith("by=ca") ? "qty" : "ca"}`;
      if (!memo.has(other)) load(other).catch(() => {});
    }
    return () => { alive = false; };
  }, [block.source, block.period, block.sortBy, dataTick, date]);

  if (!block.source) return <Empty reason="Aucune source choisie" />;
  if (!data) return null;
  if (!data.warning) return <DataView block={block} data={data} />;
  // Chiffre pas sûr : on le dit, en clair, au-dessus du bloc.
  return (
    <div className="flex flex-col h-full gap-1">
      <p role="status" title={data.warning} className="text-[11px] leading-snug text-[#E6C77E] bg-[#2a2416] rounded px-2 py-1 line-clamp-2">{data.warning}</p>
      <div className="flex-1 min-h-0"><DataView block={block} data={data} /></div>
    </div>
  );
}

function DataView({ block, data }: { block: Block; data: DataResult }) {
  if (data.kind === "empty") return <Empty reason={data.reason} />;

  if (data.kind === "kpi") {
    const delta = data.ref && data.ref.value ? Math.round(((data.value - data.ref.value) / data.ref.value) * 100) : null;
    // % de l'objectif, sans plafond (121 % si on le dépasse) ; la barre, elle, s'arrête au bout.
    const pct = data.goal && data.goal.value ? Math.round((data.value / data.goal.value) * 100) : null;
    const pace = data.pace !== undefined && pct !== null && pct < 100 ? Math.min(100, Math.round(data.pace * 100)) : null;
    const short = (n: number) => (n >= 100000 ? `${Math.round(n / 1000).toLocaleString("fr-FR")} k` : n.toLocaleString("fr-FR"));
    const isMonth = data.projection !== undefined || data.goal?.label.includes("mois");
    return (
      <div className="flex flex-col gap-1 h-full justify-center">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-serif text-4xl leading-none font-semibold text-gold">{fmt(data.value, data.unit)}</span>
          {delta !== null && (
            <span title={`${data.ref!.label} : ${fmt(data.ref!.value, data.unit)}`} className={`text-xs font-semibold rounded px-1.5 py-0.5 ${delta >= 0 ? "bg-[#1d3324] text-[var(--green)]" : "bg-[var(--red-bg)] text-[var(--red)]"}`}>
              {delta >= 0 ? "▲" : "▼"} {delta >= 0 ? "+" : ""}{delta} % <span className="font-normal opacity-80">vs N-1 {isMonth ? "à date" : data.ref!.label.includes("à ") ? "même heure" : ""}</span>
            </span>
          )}
        </div>
        {pct !== null ? (
          <div className="flex flex-col gap-0.5" title={[data.ref && `${data.ref.label} : ${fmt(data.ref.value, data.unit)}`, `${data.goal!.label} : ${fmt(data.goal!.value, data.unit)}`, pace !== null && `Attendu à cette date pour suivre N-1 : ${pace} %`, data.projection !== undefined && `Projection fin de mois : ${fmt(data.projection, data.unit)}`].filter(Boolean).join("\n")}>
            <div className="relative h-1.5 rounded-full bg-line" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Objectif atteint à ${pct} %`}>
              <div className={`h-full rounded-full ${pct >= 100 ? "bg-[var(--green)]" : "bg-gold"}`} style={{ width: `${Math.min(100, pct)}%` }} />
              {pace !== null && <div className="absolute -top-1 h-3.5 w-0.5 bg-ink-2 rounded" style={{ left: `calc(${pace}% - 1px)` }} aria-hidden />}
            </div>
            <span className={`text-[11px] whitespace-nowrap truncate ${pct >= 100 ? "text-[var(--green)] font-semibold" : "text-muted"}`}>
              {pct >= 100 ? `Objectif dépassé · ${pct} %` : `${pct} % de l'objectif${pace !== null ? ` · attendu ${pace} %` : ""}`}
              {data.projection !== undefined ? <span className="text-muted font-normal"> · proj. {short(data.projection)}{data.unit ? ` ${data.unit}` : ""}</span> : null}
            </span>
          </div>
        ) : data.ref ? (
          <div className="text-[11px] text-muted truncate">{data.ref.label} : {fmt(data.ref.value, data.unit)}</div>
        ) : null}
      </div>
    );
  }

  if (data.kind === "list") {
    const tone = { bad: "text-[var(--red)]", warn: "text-[#E6C77E]", good: "text-[var(--green)]" } as const;
    return (
      <ul className="flex flex-col gap-2 text-sm">
        {data.items.map((it, i) => (
          <li key={i} className="flex gap-3 justify-between border-b border-line pb-2 last:border-0">
            <span className="text-ink-2">{it.label}</span>
            {it.value && <span className={`text-right ${it.tone ? tone[it.tone] : "text-muted"}`}>{it.value}</span>}
          </li>
        ))}
      </ul>
    );
  }

  if (data.kind === "table") {
    return (
      <div className="flex flex-col gap-2 h-full">
        <div className="overflow-auto flex-1">
          <table className="w-full text-sm">
            <thead><tr>{data.columns.map((c, i) => <th key={i} scope="col" className={`text-[11px] font-normal text-muted pb-1.5 ${i ? "text-right" : "text-left"}`}>{c}</th>)}</tr></thead>
            <tbody>
              {data.rows.map((r, i) => (
                <tr key={i} className={`border-t border-line ${r.tone === "muted" ? "text-muted" : ""}`}>
                  {r.cells.map((c, j) => <td key={j} className={`py-1.5 ${j ? "text-right whitespace-nowrap pl-2" : "text-ink-2"} ${r.tone === "warn" && j === 0 ? "text-[#E6C77E]" : ""}`}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.note && <p className="text-[11px] text-muted leading-snug">{data.note}</p>}
      </div>
    );
  }

  if (data.kind === "heatmap") {
    const max = Math.max(1, ...data.values.flat());
    return (
      <div className="overflow-auto h-full">
        <table className="w-full text-[11px] border-separate border-spacing-0.5" aria-label={`Affluence moyenne (${data.unit})`}>
          <thead><tr><th />{data.cols.map((c) => <th key={c} scope="col" className="font-normal text-muted px-0.5">{c}</th>)}</tr></thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r}>
                <th scope="row" className="font-normal text-muted text-left pr-1">{r}</th>
                {data.values[i].map((v, j) => (
                  <td key={j} title={`${r} ${data.cols[j]} : ${v} ${data.unit} en moyenne`} className="text-center rounded h-7 min-w-7" style={{ background: v ? `rgba(210,174,92,${0.08 + 0.85 * (v / max)})` : "#1a1915", color: v / max > 0.55 ? "#12110e" : "#d8d2c2" }}>
                    {v || ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const points = data.points;
  const two = points.some((p) => p.compare !== undefined);
  const [l1, l2] = data.legend ?? ["", ""];
  const kind = block.chart ?? "bars";
  const axis = { stroke: "#5A5446", fontSize: 11, tickLine: false };
  const tip = { contentStyle: { background: "#1E1C17", border: "1px solid #3A372F", borderRadius: 8, color: "#EDE6D6" }, formatter: (v: unknown) => fmt(Number(v ?? 0), data.unit) };

  return (
    <div className="flex flex-col h-full">
    {two && l1 && (
      <div className="flex gap-3 text-[11px] text-muted mb-1">
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-gold" />{l1}</span>
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#8C8574]" />{l2}</span>
      </div>
    )}
    <div className="flex-1 min-h-0">
    <ResponsiveContainer width="100%" height="100%" minHeight={120}>
      {kind === "donut" ? (
        <PieChart>
          <Pie data={points} dataKey="value" nameKey="label" innerRadius="55%" outerRadius="85%" paddingAngle={2} stroke="none">
            {points.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
          </Pie>
          <Tooltip {...tip} />
        </PieChart>
      ) : kind === "line" ? (
        <LineChart data={points}>
          <CartesianGrid stroke="#2C2A24" vertical={false} />
          <XAxis dataKey="label" {...axis} /><YAxis {...axis} width={40} />
          <Tooltip {...tip} />
          <Line dataKey="value" name={l1} stroke={GOLD} strokeWidth={2.5} dot={false} />
          {two && <Line dataKey="compare" name={l2} stroke="#8C8574" strokeWidth={1.5} strokeDasharray="4 3" dot={false} />}
        </LineChart>
      ) : kind === "area" ? (
        <AreaChart data={points}>
          <CartesianGrid stroke="#2C2A24" vertical={false} />
          <XAxis dataKey="label" {...axis} /><YAxis {...axis} width={40} />
          <Tooltip {...tip} />
          <Area dataKey="value" name={l1} stroke={GOLD} fill={GOLD} fillOpacity={0.25} strokeWidth={2.5} />
          {two && <Area dataKey="compare" name={l2} stroke="#8C8574" fill="#8C8574" fillOpacity={0.1} strokeWidth={1.5} strokeDasharray="4 3" />}
        </AreaChart>
      ) : (
        <BarChart data={points}>
          <CartesianGrid stroke="#2C2A24" vertical={false} />
          <XAxis dataKey="label" {...axis} /><YAxis {...axis} width={40} />
          <Tooltip {...tip} cursor={{ fill: "#2C2A24" }} />
          <Bar dataKey="value" name={l1} fill={GOLD} radius={[4, 4, 0, 0]} />
          {two && <Bar dataKey="compare" name={l2} fill="#5A5446" radius={[4, 4, 0, 0]} />}
        </BarChart>
      )}
    </ResponsiveContainer>
    </div>
    </div>
  );
}

function Empty({ reason }: { reason: string }) {
  return <div className="text-xs text-muted leading-relaxed">— · {reason}</div>;
}
