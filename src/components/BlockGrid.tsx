"use client";
// Grille de blocs déplaçables et redimensionnables (en mode édition).
// Sur téléphone, les blocs s'empilent sur une colonne dans le même ordre.
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";
import type { Block } from "@/lib/blocks";
import { useHub } from "./HubContext";
import BlockFrame from "./BlockFrame";

export default function BlockGrid() {
  const hub = useHub();
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true });
  const blocks = hub.blocks.filter((b) => !b.visibleTo || b.visibleTo.includes(hub.user.role));
  const mobile = mounted && width < 700;

  const ordered = [...blocks].filter((b) => !b.hideOnMobile).sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);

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
          {ordered.map((b) => (
            <div key={b.id} style={{ height: b.type === "kpi" ? 120 : Math.max(220, Math.min(b.layout.h * 48, 640)) }}>
              <BlockFrame block={b} />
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
