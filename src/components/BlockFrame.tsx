"use client";
import { PERIODS, supportsPeriod, supportsSort, type Block, type ChartKind } from "@/lib/blocks";
import { useHub } from "./HubContext";
import DataBlock from "./blocks/DataBlock";
import NoteBlock from "./blocks/NoteBlock";
import ToolBlock from "./blocks/ToolBlock";
import Link from "next/link";
import { useState } from "react";
import Spinner from "./Spinner";

const KINDS: Array<[ChartKind, string]> = [["bars", "Barres"], ["line", "Courbe"], ["area", "Aire"], ["donut", "Anneau"]];

export default function BlockFrame({ block }: { block: Block }) {
  const hub = useHub();
  const editing = hub.editing;
  const [loading, setLoading] = useState(false);

  return (
    <section
      className={`h-full flex flex-col rounded-xl bg-panel p-4 overflow-hidden ${editing ? "border border-dashed border-[#5a5446]" : "border border-line"}`}
      aria-label={block.title}
    >
      <div className="flex items-center gap-2 mb-2 min-h-6">
        {editing && (
          <span className="drag-handle cursor-move text-muted select-none" title="Déplacer" aria-hidden>
            ⠿
          </span>
        )}
        <h2 className="text-sm font-semibold truncate">{block.title}</h2>
        <span className="flex-1 flex items-center min-w-4">{loading && <Spinner size={14} label="Chargement du bloc" />}</span>
        {supportsSort(block.source) && (
          <div role="group" aria-label="Trier par" className="flex gap-0.5 rounded-lg bg-bg p-0.5">
            {([["ca", "CA"], ["qty", "Quantité"]] as const).map(([k, l]) => {
              const current = block.sortBy ?? (/[?&]by=qty/.test(block.source ?? "") ? "qty" : "ca");
              return (
                <button key={k} aria-pressed={current === k} onClick={() => hub.updateBlock(block.id, { sortBy: k })} className={`rounded-md px-2 py-1 text-[11px] ${current === k ? "bg-gold text-bg font-semibold" : "text-muted"}`}>{l}</button>
              );
            })}
          </div>
        )}
        {block.periodPicker && supportsPeriod(block.source) && (
          <div role="group" aria-label="Période" className="flex gap-0.5 rounded-lg bg-bg p-0.5">
            {PERIODS.map(([p, l]) => {
              const current = block.period ?? 30;
              return (
                <button
                  key={p}
                  aria-pressed={current === p}
                  onClick={() => hub.updateBlock(block.id, { period: p })}
                  className={`rounded-md px-2 py-1 text-[11px] ${current === p ? "bg-gold text-bg font-semibold" : "text-muted"}`}
                >
                  {l}
                </button>
              );
            })}
          </div>
        )}
        {block.type === "chart" && (
          <div role="group" aria-label="Type de graphique" className="flex gap-0.5 rounded-lg bg-bg p-0.5">
            {KINDS.map(([k, l]) => (
              <button
                key={k}
                aria-pressed={block.chart === k}
                onClick={() => hub.updateBlock(block.id, { chart: k })}
                className={`rounded-md px-2 py-1 text-[11px] ${block.chart === k ? "bg-gold text-bg font-semibold" : "text-muted"}`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        {editing && (
          <button onClick={() => hub.removeBlock(block.id)} className="text-muted hover:text-[var(--red)] text-sm px-1" aria-label={`Supprimer le bloc ${block.title}`}>
            ×
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        {(block.type === "kpi" || block.type === "chart" || block.type === "list") && <DataBlock block={block} onLoading={setLoading} />}
        {block.type === "note" && <NoteBlock block={block} />}
        {block.type === "shortcut" && (
          <Link href={block.href ?? "/"} className="inline-flex rounded-lg bg-gold text-bg font-semibold px-4 py-2.5 text-sm">{block.text ?? "Ouvrir"}</Link>
        )}
        {!["kpi", "chart", "list", "note", "shortcut"].includes(block.type) && <ToolBlock block={block} />}
      </div>
    </section>
  );
}
