"use client";
import { useEffect, useRef, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { supportsSort, type Block } from "@/lib/blocks";
import type { DataResult } from "@/lib/data/sources";
import { useHub } from "@/components/HubContext";
import Spinner from "@/components/Spinner";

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

export default function DataBlock({ block }: { block: Block }) {
  const [data, setData] = useState<DataResult | null>(null);
  const [loading, setLoading] = useState(false);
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
  if (!data) return <div className="h-full min-h-12 grid place-items-center"><Spinner size={26} /></div>;
  return (
    <div className="relative h-full">
      {loading && <span className="absolute top-0 right-0 z-10"><Spinner label="Mise à jour" /></span>}
      <DataView block={block} data={data} />
    </div>
  );
}

function DataView({ block, data }: { block: Block; data: DataResult }) {
  if (data.kind === "empty") return <Empty reason={data.reason} />;

  if (data.kind === "kpi") {
    return (
      <div className="font-serif text-4xl font-semibold text-gold">{fmt(data.value, data.unit)}</div>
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

  const points = data.points;
  const kind = block.chart ?? "bars";
  const axis = { stroke: "#5A5446", fontSize: 11, tickLine: false };
  const tip = { contentStyle: { background: "#1E1C17", border: "1px solid #3A372F", borderRadius: 8, color: "#EDE6D6" }, formatter: (v: unknown) => fmt(Number(v ?? 0), data.unit) };

  return (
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
          <Line dataKey="value" stroke={GOLD} strokeWidth={2.5} dot={false} />
        </LineChart>
      ) : kind === "area" ? (
        <AreaChart data={points}>
          <CartesianGrid stroke="#2C2A24" vertical={false} />
          <XAxis dataKey="label" {...axis} /><YAxis {...axis} width={40} />
          <Tooltip {...tip} />
          <Area dataKey="value" stroke={GOLD} fill={GOLD} fillOpacity={0.25} strokeWidth={2.5} />
        </AreaChart>
      ) : (
        <BarChart data={points}>
          <CartesianGrid stroke="#2C2A24" vertical={false} />
          <XAxis dataKey="label" {...axis} /><YAxis {...axis} width={40} />
          <Tooltip {...tip} cursor={{ fill: "#2C2A24" }} />
          <Bar dataKey="value" fill={GOLD} radius={[4, 4, 0, 0]} />
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}

function Empty({ reason }: { reason: string }) {
  return <div className="text-xs text-muted leading-relaxed">— · {reason}</div>;
}
