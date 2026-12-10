"use client";
// Tiroir « Nouveau bloc » : bibliothèque. (Par conversation : écrire au chat.)
import { useState } from "react";
import type { BlockType, ChartKind } from "@/lib/blocks";
import { useHub } from "./HubContext";

const SOURCES: Array<{ id: string; label: string; kinds: BlockType[] }> = [
  { id: "sales.today.ca", label: "CA du jour", kinds: ["kpi"] },
  { id: "sales.today.covers", label: "Couverts du jour", kinds: ["kpi"] },
  { id: "sales.today.avg", label: "Ticket moyen du jour", kinds: ["kpi"] },
  { id: "sales.month.ca", label: "CA du mois", kinds: ["kpi"] },
  { id: "sales.daily7", label: "CA par jour — 7 jours", kinds: ["chart"] },
  { id: "sales.daily30", label: "CA par jour — 30 jours", kinds: ["chart"] },
  { id: "sales.hourly", label: "Affluence par heure", kinds: ["chart"] },
  { id: "sales.top30", label: "Top ventes (tous articles)", kinds: ["list"] },
  { id: "sales.top?cat=plats", label: "Top plats", kinds: ["list"] },
  { id: "sales.top?cat=entrees", label: "Top entrées", kinds: ["list"] },
  { id: "sales.top?cat=formules", label: "Top formules", kinds: ["list"] },
  { id: "sales.top?cat=boissons", label: "Top boissons", kinds: ["list"] },
  { id: "sales.top?cat=desserts", label: "Top desserts", kinds: ["list"] },
  { id: "sales.top?cat=boutique", label: "Top boutique", kinds: ["list"] },
  { id: "sales.categories", label: "CA par catégorie", kinds: ["chart"] },
  { id: "purchases.bySupplier", label: "Dépenses par fournisseur", kinds: ["chart"] },
  { id: "purchases.priceChanges", label: "Variations de prix d'achat", kinds: ["list"] },
  { id: "weather.forecast", label: "Météo 7 jours", kinds: ["list"] },
  { id: "contracts.upcoming", label: "Échéances de contrats", kinds: ["list"] },
  { id: "calendar.next", label: "Prochaines notes", kinds: ["list"] },
];

const TYPES: Array<[BlockType, string, string]> = [
  ["kpi", "Indicateur", "Un chiffre clé"],
  ["chart", "Graphique", "Barres, courbe, aire, anneau"],
  ["list", "Liste", "Top ventes, alertes, météo…"],
  ["note", "Note", "Mémo libre"],
  ["invoice-drop", "Dépôt de facture", "Envoi vers le Drive"],
  ["calendar", "Calendrier", "Notes partagées"],
  ["accounting", "Export comptable", "Excel du mois pour le comptable"],
];

export default function AddBlockPanel({ onClose }: { onClose: () => void }) {
  const hub = useHub();
  const [type, setType] = useState<BlockType>("chart");
  const [source, setSource] = useState("sales.daily7");
  const [chart, setChart] = useState<ChartKind>("bars");
  const [size, setSize] = useState<"S" | "M" | "L">("M");
  const [title, setTitle] = useState("");
  const options = SOURCES.filter((s) => s.kinds.includes(type));
  const dims = { S: { w: 3, h: 3 }, M: { w: 6, h: 5 }, L: { w: 12, h: 6 } }[size];

  function add() {
    const src = options.find((o) => o.id === source) ?? options[0];
    hub.addBlock(
      { type, title: title || src?.label || TYPES.find((t) => t[0] === type)?.[1] || "Bloc", source: src?.id, chart: type === "chart" ? chart : undefined, createdBy: "user" },
      type === "kpi" ? { w: 3, h: 2 } : dims,
    );
    onClose();
  }

  const pill = (on: boolean) => `rounded-lg px-3 py-2 text-xs ${on ? "bg-gold text-bg font-semibold" : "border border-line-2 text-ink-2"}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose}>
      <aside aria-label="Nouveau bloc" className="w-full max-w-md h-full overflow-y-auto bg-[#18170f] border-l border-line-2 p-6 flex flex-col gap-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center">
          <h2 className="font-serif text-3xl font-semibold">Nouveau bloc</h2>
          <button onClick={onClose} aria-label="Fermer" className="size-10 rounded-lg border border-line-2 text-muted">×</button>
        </div>
        <p className="text-xs text-muted">Astuce : tu peux aussi le demander au chat, par exemple « fais-moi un bloc avec les ventes de café par mois ».</p>

        <div className="grid grid-cols-2 gap-2">
          {TYPES.map(([t, l, d]) => (
            <button key={t} onClick={() => { setType(t); const first = SOURCES.find((s) => s.kinds.includes(t)); if (first) setSource(first.id); }} className={`text-left rounded-xl p-3 min-h-16 ${type === t ? "border border-gold bg-gold-soft" : "border border-line bg-panel"}`}>
              <div className="text-sm font-semibold">{l}</div><div className="text-xs text-muted mt-0.5">{d}</div>
            </button>
          ))}
        </div>

        <label className="flex flex-col gap-1.5 text-xs text-muted">Titre
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="(automatique)" className="rounded-lg border border-line-2 bg-bg px-3 py-2.5 text-sm text-ink" />
        </label>

        {options.length > 0 && (
          <label className="flex flex-col gap-1.5 text-xs text-muted">Données
            <select value={source} onChange={(e) => setSource(e.target.value)} className="rounded-lg border border-line-2 bg-bg px-3 py-2.5 text-sm text-ink">
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        )}

        {type === "chart" && (
          <div className="flex flex-col gap-1.5"><span className="text-xs text-muted">Affichage</span>
            <div className="flex gap-1.5 flex-wrap">
              {(["bars", "line", "area", "donut"] as ChartKind[]).map((k) => (
                <button key={k} onClick={() => setChart(k)} className={pill(chart === k)}>{{ bars: "Barres", line: "Courbe", area: "Aire", donut: "Anneau" }[k]}</button>
              ))}
            </div>
          </div>
        )}
        {type !== "kpi" && (
          <div className="flex flex-col gap-1.5"><span className="text-xs text-muted">Taille</span>
            <div className="flex gap-1.5">{(["S", "M", "L"] as const).map((s) => <button key={s} onClick={() => setSize(s)} className={pill(size === s) + " w-11"}>{s}</button>)}</div>
          </div>
        )}

        <button onClick={add} className="mt-auto rounded-xl bg-gold text-bg font-semibold py-3 min-h-12">Ajouter à la page</button>
      </aside>
    </div>
  );
}
