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
  const saved = await kvGet<Block[] | null>(`layout:${user.id}:${page}`, null);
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
