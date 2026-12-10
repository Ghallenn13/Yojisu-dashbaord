import { NextResponse } from "next/server";
import { getSource } from "@/lib/data/sources";

export async function GET(req: Request) {
  const source = new URL(req.url).searchParams.get("source");
  if (!source) return NextResponse.json({ kind: "empty", reason: "Source manquante" });
  return NextResponse.json(await getSource(source));
}
