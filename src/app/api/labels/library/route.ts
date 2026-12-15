import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet, kvSet } from "@/lib/store";
import { labelKey, searchLabels, type Label, type LibraryLabel } from "@/lib/labels";

// Étiquettes déjà faites : recherche (?q=) et derniers tirages.
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  // Premier passage : la bibliothèque démarre avec le dernier brouillon d'étiquettes.
  if (!(await kvGet<boolean>("labels:library:seeded", false))) {
    const draft = await kvGet<{ labels: Label[] } | null>("labels:draft", null);
    const lib0 = await kvGet<Record<string, LibraryLabel>>("labels:library", {});
    for (const l of draft?.labels.filter((x) => x.boutique) ?? []) lib0[labelKey(l)] ??= { ...l, savedAt: new Date().toISOString() };
    await kvSet("labels:library", lib0);
    await kvSet("labels:library:seeded", true);
  }
  const [results, history, lib] = await Promise.all([
    searchLabels(q, 30),
    kvGet<Array<{ title: string; at: string; count: number; labels: Label[] }>>("labels:history", []),
    kvGet<Record<string, LibraryLabel>>("labels:library", {}),
  ]);
  return NextResponse.json({ results, history: history.slice(0, 15), total: Object.keys(lib).length });
}

/** Retire une étiquette de la bibliothèque. */
export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const l = (await req.json().catch(() => null)) as Label | null;
  if (!l) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  const lib = await kvGet<Record<string, LibraryLabel>>("labels:library", {});
  delete lib[labelKey(l)];
  await kvSet("labels:library", lib);
  return NextResponse.json({ ok: true });
}
