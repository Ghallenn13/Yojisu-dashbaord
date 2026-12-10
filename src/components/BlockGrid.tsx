"use client";
// Grille de blocs déplaçables et redimensionnables (en mode édition).
// Sur téléphone, les blocs s'empilent sur une colonne avec leur propre ordre (réglable en mode édition).
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";
import type { Block } from "@/lib/blocks";
import { useHub } from "./HubContext";
import BlockFrame from "./BlockFrame";

export default function BlockGrid() {
  const hub = useHub();
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const blocks = hub.blocks.filter((b) => !b.visibleTo || b.visibleTo.includes(hub.user.role));
  const mobile = mounted && width < 700;

  // Ordre téléphone : celui choisi sur téléphone, sinon l'ordre de l'ordi (de haut en bas, de gauche à droite).
  const desktopOrder = [...blocks].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const mobileAll = desktopOrder
    .map((b, i) => ({ b, k: b.mobile?.order ?? 1000 + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.b);
  const hiddenOnPhone = (b: Block) => b.mobile?.hidden ?? !!b.hideOnMobile;
  const ordered = hub.editing ? mobileAll : mobileAll.filter((b) => !hiddenOnPhone(b));

  function saveMobile(list: Block[], patch?: { id: string; hidden: boolean }) {
    const pos = new Map(list.map((b, i) => [b.id, i]));
    hub.setBlocks(hub.page, hub.blocks.map((b) => {
      if (!pos.has(b.id)) return b;
      const hidden = patch && patch.id === b.id ? patch.hidden : hiddenOnPhone(b);
      return { ...b, mobile: { order: pos.get(b.id), hidden } };
    }));
  }
  function move(id: string, dir: -1 | 1) {
    const list = [...mobileAll];
    const i = list.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    saveMobile(list);
  }

  const layout = blocks.map((b) => ({ i: b.id, ...b.layout, minW: 2, minH: 2 }));

  function onLayoutChange(next: ReadonlyArray<{ i: string; x: number; y: number; w: number; h: number }>) {
    if (!hub.editing) return;
    const changed = next.some((l) => {
      const b = blocks.find((x) => x.id === l.i);
      return b && (b.layout.x !== l.x || b.layout.y !== l.y || b.layout.w !== l.w || b.layout.h !== l.h);
    });
    if (!changed) return;
    const updated: Block[] = hub.blocks.map((b) => {
      const l = next.find((x) => x.i === b.id);
      return l ? { ...b, layout: { x: l.x, y: l.y, w: l.w, h: l.h } } : b;
    });
    hub.setBlocks(hub.page, updated);
  }

  // Le conteneur mesuré est toujours affiché, pour que la largeur soit connue.
  return (
    <div ref={containerRef}>
      {hub.loading && <div className="text-sm text-muted p-4">Chargement…</div>}
      {!hub.loading && mobile && (
        <div className="flex flex-col gap-3">
          {hub.editing && <p className="text-xs text-muted">Disposition du téléphone : l&apos;ordre et les blocs masqués ici ne changent pas l&apos;ordi.</p>}
          {ordered.map((b, i) => (
            <div key={b.id} className={hub.editing && hiddenOnPhone(b) ? "opacity-40" : ""}>
              {hub.editing && (
                <div className="flex items-center gap-1 mb-1">
                  <button onClick={() => move(b.id, -1)} disabled={i === 0} aria-label={`Monter ${b.title}`} className="size-10 rounded-lg border border-line-2 disabled:opacity-30">▲</button>
                  <button onClick={() => move(b.id, 1)} disabled={i === ordered.length - 1} aria-label={`Descendre ${b.title}`} className="size-10 rounded-lg border border-line-2 disabled:opacity-30">▼</button>
                  <button onClick={() => saveMobile(mobileAll, { id: b.id, hidden: !hiddenOnPhone(b) })} className="ml-auto rounded-lg border border-line-2 px-3 min-h-10 text-xs">
                    {hiddenOnPhone(b) ? "Afficher sur téléphone" : "Masquer sur téléphone"}
                  </button>
                </div>
              )}
              <div style={{ height: b.type === "kpi" ? 120 : Math.max(220, Math.min(b.layout.h * 48, 640)) }}>
                <BlockFrame block={b} />
              </div>
            </div>
          ))}
        </div>
      )}
      {!hub.loading && mounted && !mobile && (
        <ReactGridLayout
          width={width}
          layout={layout}
          gridConfig={{ cols: 12, rowHeight: 48, margin: [12, 12], containerPadding: [0, 0] }}
          dragConfig={{ enabled: hub.editing, handle: ".drag-handle" }}
          resizeConfig={{ enabled: hub.editing }}
          onLayoutChange={onLayoutChange}
        >
          {blocks.map((b) => (
            <div key={b.id}>
              <BlockFrame block={b} />
            </div>
          ))}
        </ReactGridLayout>
      )}
      {!hub.loading && !blocks.length && <div className="text-sm text-muted">Aucun bloc. Passe en mode « Modifier la page » pour en ajouter.</div>}
    </div>
  );
}
