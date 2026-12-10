"use client";
import { useEffect, useState } from "react";
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import type { Block } from "@/lib/blocks";
import type { DataResult } from "@/lib/data/sources";
import { useHub } from "@/components/HubContext";

const GOLD = "#D2AE5C";
const PALETTE = ["#D2AE5C", "#8C7A4E", "#E0614A", "#A8C79A", "#5A5446", "#A9C4E8"];
const fmt = (n: number, unit: string) => `${n.toLocaleString("fr-FR")}${unit ? ` ${unit}` : ""}`;

export default function DataBlock({ block }: { block: Block }) {
  const [data, setData] = useState<DataResult | null>(null);
  const { dataTick, viewDate, page } = useHub();
  const date = page === "accueil" ? viewDate : null;

  useEffect(() => {
    if (!block.source) return;
    let alive = true;
    // Après « Actualiser », on garde l'ancien chiffre affiché le temps de recevoir le nouveau.
    fetch(`/api/data?source=${encodeURIComponent(block.source)}${block.period ? `&days=${block.period}` : ""}${date ? `&date=${date}` : ""}${block.sortBy ? `&by=${block.sortBy}` : ""}${dataTick ? `&fresh=1&t=${dataTick}` : ""}`)
      .then((r) => r.json())
      .then((d) => alive && setData(d))
      .catch(() => alive && setData({ kind: "empty", reason: "Erreur de chargement" }));
    return () => { alive = false; };
  }, [block.source, block.period, block.sortBy, dataTick, date]);

  if (!block.source) return <Empty reason="Aucune source choisie" />;
  if (!data) return <div className="text-xs text-muted">Chargement…</div>;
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
