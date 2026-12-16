import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet, kvSet } from "@/lib/store";
import { getModule } from "@/lib/modules";
import type { Block } from "@/lib/blocks";

// Disposition des blocs, propre à chaque utilisateur et à chaque page.
// L'historique garde les 30 dernières versions pour pouvoir annuler.

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const page = new URL(req.url).searchParams.get("page") ?? "accueil";
  const mod = getModule(page);
  if (!mod) return NextResponse.json({ error: "Page inconnue" }, { status: 404 });
  let saved = await kvGet<Block[] | null>(`layout:${user.id}:${page}`, null);
  if (!saved && page === "agenda") saved = await mergeAgenda(user.id);
  if (saved) saved = await migrate(user.id, page, saved, mod.defaultBlocks);
  if (saved) saved = await addFicheBlocks(user.id, page, saved);
  if (saved && page === "agenda") saved = await addIncidentsBlock(user.id, saved);
  return NextResponse.json({ blocks: saved ?? mod.defaultBlocks });
}

export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { page, blocks } = (await req.json()) as { page: string; blocks: Block[] };
  if (!getModule(page) || !Array.isArray(blocks)) return NextResponse.json({ error: "Données invalides" }, { status: 400 });

  const key = `layout:${user.id}:${page}`;
  const previous = await kvGet<Block[] | null>(key, null);
  if (previous) {
    const histKey = `history:${user.id}:${page}`;
    const hist = await kvGet<Block[][]>(histKey, []);
    await kvSet(histKey, [previous, ...hist].slice(0, 30));
  }
  await kvSet(key, blocks);
  return NextResponse.json({ ok: true });
}

/** Annuler : revient à la version précédente. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { page } = (await req.json()) as { page: string };
  const histKey = `history:${user.id}:${page}`;
  const [prev, ...rest] = await kvGet<Block[][]>(histKey, []);
  if (!prev) return NextResponse.json({ error: "Rien à annuler" }, { status: 404 });
  await kvSet(`layout:${user.id}:${page}`, prev);
  await kvSet(histKey, rest);
  return NextResponse.json({ blocks: prev });
}

/** Mise à jour unique des pages déjà personnalisées (refonte comparaison N-1 / prévisions, déc. 2026).
 *  L'ancienne version reste dans l'historique : « Annuler » la remet. */
const MIGRATION = "v2-n1-prevision";
async function migrate(userId: string, page: string, blocks: Block[], defaults: Block[]): Promise<Block[]> {
  if (page !== "accueil" && page !== "ventes") return blocks;
  const flag = `migrated:${MIGRATION}:${userId}:${page}`;
  if (await kvGet<boolean>(flag, false)) return blocks;
  let next: Block[];
  if (page === "ventes") {
    // Les blocs ajoutés à la main (hors défauts d'origine) sont gardés, placés en bas.
    const ORIGINAL = new Set(["k1", "k2", "k3", "c1", "l1", "c2", "l2", "x1"]);
    const extra = blocks.filter((b) => !ORIGINAL.has(b.id));
    const bottom = Math.max(...defaults.map((b) => b.layout.y + b.layout.h));
    next = [...defaults, ...extra.map((b, i) => ({ ...b, layout: { ...b.layout, x: (i % 2) * 6, y: bottom + Math.floor(i / 2) * 5 } }))];
  } else {
    next = blocks.map((b) => (b.source === "weather.forecast" ? { ...b, title: "Prévision de fréquentation", source: "forecast.week" } : b));
    if (!next.some((b) => b.source === "sales.month.ca")) {
      const free = findSpot(next, 3, 2);
      next.push({ id: "k5", type: "kpi", title: "CA du mois", source: "sales.month.ca", layout: { x: free.x, y: free.y, w: 3, h: 2 } });
    }
  }
  const histKey = `history:${userId}:${page}`;
  await kvSet(histKey, [blocks, ...(await kvGet<Block[][]>(histKey, []))].slice(0, 30));
  await kvSet(`layout:${userId}:${page}`, next);
  await kvSet(flag, true);
  return next;
}

/** Première place libre (grille de 12 colonnes) pour un bloc w × h. */
function findSpot(blocks: Block[], w: number, h: number): { x: number; y: number } {
  const taken = (x: number, y: number) => blocks.some((b) => x < b.layout.x + b.layout.w && x + w > b.layout.x && y < b.layout.y + b.layout.h && y + h > b.layout.y);
  for (let y = 0; y < 200; y++) for (let x = 0; x + w <= 12; x++) if (!taken(x, y)) return { x, y };
  return { x: 0, y: 200 };
}

/** Agenda = anciennes pages Calendrier + Contrats : on reprend les blocs tels que Raphaël les avait réglés,
 *  ceux des contrats placés sous ceux du calendrier. */
async function mergeAgenda(userId: string): Promise<Block[] | null> {
  const [cal, con] = await Promise.all([kvGet<Block[] | null>(`layout:${userId}:calendrier`, null), kvGet<Block[] | null>(`layout:${userId}:contrats`, null)]);
  if (!cal && !con) return null;
  const calBlocks = cal ?? (getModule("agenda")!.defaultBlocks.filter((b) => b.type === "calendar"));
  const conBlocks = con ?? (getModule("agenda")!.defaultBlocks.filter((b) => b.type === "contracts"));
  const bottom = Math.max(0, ...calBlocks.map((b) => b.layout.y + b.layout.h));
  const ids = new Set(calBlocks.map((b) => b.id));
  const merged = [
    ...calBlocks,
    ...conBlocks.map((b) => ({ ...b, id: ids.has(b.id) ? `c_${b.id}` : b.id, layout: { ...b.layout, y: b.layout.y + bottom }, mobile: b.mobile?.order !== undefined ? { ...b.mobile, order: b.mobile.order + 100 } : b.mobile })),
  ];
  await kvSet(`layout:${userId}:agenda`, merged);
  return merged;
}

/** Fiches techniques (validé par Raphaël le 15/12) : bloc en tête de Recettes & fiches, bloc ratio en bas d'Achats & marges. Une seule fois. */
async function addFicheBlocks(userId: string, page: string, blocks: Block[]): Promise<Block[]> {
  if (page !== "recettes" && page !== "achats") return blocks;
  const flag = `migrated:fiches:${userId}:${page}`;
  if (await kvGet<boolean>(flag, false)) return blocks;
  let next = blocks;
  if (page === "recettes" && !blocks.some((b) => b.type === "fiches")) {
    next = [{ id: "f1", type: "fiches", title: "Fiches techniques", layout: { x: 0, y: 0, w: 12, h: 14 }, mobile: { order: 0 } }, ...blocks.map((b) => ({ ...b, layout: { ...b.layout, y: b.layout.y + 14 } }))];
  }
  if (page === "achats" && !blocks.some((b) => b.source === "fiches.ratios")) {
    const bottom = Math.max(0, ...blocks.map((b) => b.layout.y + b.layout.h));
    next = [...blocks, { id: "m1", type: "list", title: "Ratio matière des plats", source: "fiches.ratios", layout: { x: 0, y: bottom, w: 12, h: 6 } }];
  }
  if (next !== blocks) {
    const histKey = `history:${userId}:${page}`;
    await kvSet(histKey, [blocks, ...(await kvGet<Block[][]>(histKey, []))].slice(0, 30));
    await kvSet(`layout:${userId}:${page}`, next);
  }
  await kvSet(flag, true);
  return next;
}

/** Incidents (validé par Raphaël le 16/12) : bloc ajouté une fois en bas de l'Agenda. */
async function addIncidentsBlock(userId: string, blocks: Block[]): Promise<Block[]> {
  const flag = `migrated:incidents:${userId}:agenda`;
  if (await kvGet<boolean>(flag, false)) return blocks;
  let next = blocks;
  if (!blocks.some((b) => b.type === "incidents")) {
    const bottom = Math.max(0, ...blocks.map((b) => b.layout.y + b.layout.h));
    next = [...blocks, { id: "i1", type: "incidents", title: "Incidents", layout: { x: 0, y: bottom, w: 12, h: 8 } }];
    const histKey = `history:${userId}:agenda`;
    await kvSet(histKey, [blocks, ...(await kvGet<Block[][]>(histKey, []))].slice(0, 30));
    await kvSet(`layout:${userId}:agenda`, next);
  }
  await kvSet(flag, true);
  return next;
}
