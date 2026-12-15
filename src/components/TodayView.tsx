"use client";
// Vue téléphone « Aujourd'hui » : l'essentiel du jour, sans tout le tableau de bord.
import { useState } from "react";
import DataBlock from "./blocks/DataBlock";
import Spinner from "./Spinner";
import type { Block } from "@/lib/blocks";

const card = (id: string, title: string, source: string, type: Block["type"] = "kpi"): Block => ({ id, type, title, source, layout: { x: 0, y: 0, w: 12, h: 2 } });
const KPIS = [card("t1", "CA du jour", "sales.today.ca"), card("t2", "Couverts", "sales.today.covers"), card("t3", "Ticket moyen", "sales.today.avg"), card("t4", "CA du mois", "sales.month.ca")];

function Card({ block, tall }: { block: Block; tall?: boolean }) {
  const [loading, setLoading] = useState(true);
  return (
    <section className={`rounded-2xl border border-line bg-panel p-3 flex flex-col gap-2 ${tall ? "" : "min-h-28"}`} aria-label={block.title}>
      <h2 className="flex items-center gap-2 text-xs text-muted font-normal">{block.title}{loading && <Spinner />}</h2>
      <div className={tall ? "" : "flex-1"}><DataBlock block={block} onLoading={setLoading} /></div>
    </section>
  );
}

export default function TodayView({ onFull }: { onFull: () => void }) {
  return (
    <div className="flex flex-col gap-3 pb-24">
      <div className="grid grid-cols-2 gap-3">
        {KPIS.map((b) => <Card key={b.id} block={b} />)}
      </div>
      <Card block={card("t5", "Ce soir", "forecast.tonight", "list")} tall />
      <Card block={card("t6", "Alertes", "alerts.today", "list")} tall />
      <button onClick={onFull} className="rounded-xl border border-line-2 min-h-12 text-sm text-ink-2">Voir tout le tableau de bord</button>
    </div>
  );
}
