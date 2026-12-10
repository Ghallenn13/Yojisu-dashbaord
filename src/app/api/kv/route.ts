import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvGet, kvSet } from "@/lib/store";

// Données partagées simples (listes) lues et écrites par les modules.
const ALLOWED: Record<string, { write: Array<"admin" | "direction" | "comptable"> }> = {
  contracts: { write: ["admin", "direction"] },
  recipes: { write: ["admin", "direction"] },
  "chef:ideas": { write: ["admin", "direction"] },
  "studio:presets": { write: ["admin", "direction"] },
};

export async function GET(req: Request) {
  const user = await getUser();
  const key = new URL(req.url).searchParams.get("key") ?? "";
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!ALLOWED[key]) return NextResponse.json({ error: "Clé non autorisée" }, { status: 400 });
  return NextResponse.json({ value: await kvGet(key, []) });
}

export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { key, value } = (await req.json()) as { key: string; value: unknown };
  const rule = ALLOWED[key];
  if (!rule) return NextResponse.json({ error: "Clé non autorisée" }, { status: 400 });
  if (!rule.write.includes(user.role)) return NextResponse.json({ error: "Droits insuffisants" }, { status: 403 });
  if (!Array.isArray(value)) return NextResponse.json({ error: "Liste attendue" }, { status: 400 });
  await kvSet(key, value);
  return NextResponse.json({ ok: true });
}
