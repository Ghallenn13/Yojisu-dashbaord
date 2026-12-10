import { NextResponse } from "next/server";
import { getSource } from "@/lib/data/sources";

// Le premier chargement des ventes télécharge l'historique Zelty (≈1 requête/s) : on laisse le temps.
export const maxDuration = 300;

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const source = params.get("source");
  if (!source) return NextResponse.json({ kind: "empty", reason: "Source manquante" });
  return NextResponse.json(await getSource(source, { fresh: params.get("fresh") === "1", days: Number(params.get("days")) || undefined, date: params.get("date") ?? undefined, by: params.get("by") ?? undefined }), { headers: { "Cache-Control": "no-store" } });
}
