import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { runVeille, DEFAULT_TOPICS, type Digest } from "@/lib/veille";
import { kvGet, kvSet } from "@/lib/store";

export const maxDuration = 120;


export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  return NextResponse.json({ digest: await kvGet<Digest | null>("veille:last", null), topics: await kvGet<string[]>("veille:topics", DEFAULT_TOPICS) });
}

/** Génère la veille du jour (recherche web de l'API Claude). Peut aussi être appelée par une tâche planifiée. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });
  const body = await req.json().catch(() => ({}));
  if (Array.isArray(body.topics)) await kvSet("veille:topics", body.topics.slice(0, 10));
  const topics = await kvGet<string[]>("veille:topics", DEFAULT_TOPICS);

  try {
    const digest = await runVeille(topics);
    return NextResponse.json({ digest, topics });
  } catch {
    return NextResponse.json({ error: "Veille illisible, réessaie." }, { status: 500 });
  }
}
