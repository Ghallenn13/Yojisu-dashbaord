import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { getUser } from "@/lib/session";
import { connected, env } from "@/lib/env";
import { claude, extractJson } from "@/lib/claude";
import { kvGet, kvSet } from "@/lib/store";

export const maxDuration = 120;

type Digest = { date: string; essentiel: string; items: Array<{ topic: string; title: string; summary: string; url: string; source: string }> };

const DEFAULT_TOPICS = ["Réglementation restauration en France", "Tendances culinaires japonaises", "Aix-en-Provence : ouvertures et événements", "Restaurants japonais à Aix-en-Provence"];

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

  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }] as unknown as Anthropic.ToolUnion[];
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: 3000,
    system: "Tu fais la veille du restaurant Yojis'u (Aix-en-Provence). Tu cherches des actualités récentes et fiables, et tu expliques en une phrase pourquoi elles comptent pour le resto. Réponds à la fin uniquement en JSON.",
    tools,
    messages: [{ role: "user", content: `Nous sommes le ${today}. Sujets : ${topics.join(" ; ")}.\nTrouve au plus 6 actualités des 7 derniers jours.\nJSON final : {"essentiel":"3 phrases","items":[{"topic":"","title":"","summary":"","url":"","source":""}]}` }],
  });
  const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  try {
    const parsed = extractJson<Omit<Digest, "date">>(text);
    const digest: Digest = { date: new Date().toISOString(), ...parsed };
    await kvSet("veille:last", digest);
    return NextResponse.json({ digest, topics });
  } catch {
    return NextResponse.json({ error: "Veille illisible, réessaie." }, { status: 500 });
  }
}
