"use client";
// État partagé du hub : blocs de chaque page, mode édition, actions du chat.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Block } from "@/lib/blocks";
import { newBlockId, placeBelow } from "@/lib/blocks";
import type { ChatAction } from "@/app/api/chat/route";

type Hub = {
  page: string;
  setPage: (p: string) => void;
  blocks: Block[];
  loading: boolean;
  editing: boolean;
  setEditing: (v: boolean) => void;
  setBlocks: (page: string, blocks: Block[]) => void;
  updateBlock: (id: string, patch: Partial<Block>) => void;
  removeBlock: (id: string) => void;
  addBlock: (b: Omit<Block, "id" | "layout">, size?: { w: number; h: number }, page?: string) => void;
  undo: () => Promise<void>;
  applyActions: (actions: ChatAction[]) => void;
  refreshKey: Record<string, number>;
  dataTick: number;
  refreshData: () => void;
  viewDate: string | null; // jour affiché sur l'accueil (null = aujourd'hui)
  setViewDate: (d: string | null) => void;
  user: { id: string; role: "admin" | "direction" | "comptable"; open?: boolean };
};

const Ctx = createContext<Hub | null>(null);
export const useHub = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useHub hors du HubProvider");
  return v;
};

export function HubProvider({ children, user }: { children: React.ReactNode; user: Hub["user"] }) {
  const router = useRouter();
  const [page, setPage] = useState("accueil");
  const [pages, setPages] = useState<Record<string, Block[]>>({});
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [refreshKey, setRefresh] = useState<Record<string, number>>({});
  const [dataTick, setDataTick] = useState(0);
  const [viewDate, setViewDate] = useState<string | null>(null);
  const saveTimer = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const load = useCallback(async (p: string): Promise<Block[]> => {
    if (pagesRef.current[p]) return pagesRef.current[p];
    const res = await fetch(`/api/layout?page=${p}`);
    const data = await res.json();
    const blocks: Block[] = data.blocks ?? [];
    setPages((s) => ({ ...s, [p]: blocks }));
    return blocks;
  }, []);

  useEffect(() => {
    setLoading(!pagesRef.current[page]);
    load(page).finally(() => setLoading(false));
  }, [page, load]);

  const persist = useCallback((p: string, blocks: Block[]) => {
    clearTimeout(saveTimer.current[p]);
    saveTimer.current[p] = setTimeout(() => {
      fetch("/api/layout", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page: p, blocks }) });
    }, 600);
  }, []);

  const setBlocks = useCallback((p: string, blocks: Block[]) => {
    setPages((s) => ({ ...s, [p]: blocks }));
    persist(p, blocks);
  }, [persist]);

  const mutate = useCallback(async (p: string, fn: (b: Block[]) => Block[]) => {
    const current = await load(p);
    setBlocks(p, fn(current));
  }, [load, setBlocks]);

  const hub: Hub = {
    page, setPage, loading, editing, setEditing, refreshKey, user,
    dataTick, refreshData: () => setDataTick((t) => t + 1),
    viewDate, setViewDate,
    blocks: pages[page] ?? [],
    setBlocks,
    updateBlock: (id, patch) => mutate(page, (bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b))),
    removeBlock: (id) => mutate(page, (bs) => bs.filter((b) => b.id !== id)),
    addBlock: (b, size = { w: 6, h: 5 }, p = page) => mutate(p, (bs) => [...bs, { ...b, id: newBlockId(), layout: placeBelow(bs, size.w, size.h) } as Block]),
    undo: async () => {
      const res = await fetch("/api/layout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ page }) });
      if (res.ok) { const d = await res.json(); setPages((s) => ({ ...s, [page]: d.blocks })); }
    },
    applyActions: (actions) => {
      for (const a of actions) {
        if (a.type === "navigate") { setPage(a.page); router.push(a.page === "accueil" ? "/" : `/${a.page}`); }
        if (a.type === "add_block") {
          const { w = 6, h = 5, ...rest } = a.block;
          mutate(a.page, (bs) => [...bs, { ...rest, id: newBlockId(), layout: placeBelow(bs, w, h) } as Block]);
        }
        if (a.type === "update_block") {
          const { w, h, ...patch } = a.patch as Partial<Block> & { w?: number; h?: number };
          mutate(a.page, (bs) => bs.map((b) => (b.id === a.id ? { ...b, ...patch, layout: { ...b.layout, ...(w ? { w: Number(w) } : {}), ...(h ? { h: Number(h) } : {}) } } : b)));
        }
        if (a.type === "remove_block") mutate(a.page, (bs) => bs.filter((b) => b.id !== a.id));
        if (a.type === "refresh") { setRefresh((r) => ({ ...r, [a.target]: (r[a.target] ?? 0) + 1 })); if (a.target === "closures") setDataTick((t) => t + 1); }
      }
    },
  };

  return <Ctx.Provider value={hub}>{children}</Ctx.Provider>;
}
