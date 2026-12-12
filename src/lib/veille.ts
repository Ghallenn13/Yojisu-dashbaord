// Veille du restaurant (recherche web via l'API Claude). Utilisée par la page Veille et par la tâche du matin.
import type Anthropic from "@anthropic-ai/sdk";
import { claude, extractJson } from "./claude";
import { env } from "./env";
import { kvGet, kvSet } from "./store";

export type Digest = { date: string; essentiel: string; items: Array<{ topic: string; title: string; summary: string; url: string; source: string }> };
export const DEFAULT_TOPICS = ["Réglementation restauration en France", "Tendances culinaires japonaises", "Aix-en-Provence : ouvertures et événements", "Restaurants japonais à Aix-en-Provence"];

export async function runVeille(topicsIn?: string[]): Promise<Digest> {
  const topics = topicsIn ?? (await kvGet<string[]>("veille:topics", DEFAULT_TOPICS));
  const today = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }] as unknown as Anthropic.ToolUnion[];
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: 3000,
    system: "Tu fais la veille du restaurant Yojis'u (Aix-en-Provence). Tu cherches des actualités récentes et fiables, et tu expliques en une phrase pourquoi elles comptent pour le resto. Réponds à la fin uniquement en JSON.",
    tools,
    messages: [{ role: "user", content: `Nous sommes le ${today}. Sujets : ${topics.join(" ; ")}.\nTrouve au plus 6 actualités des 7 derniers jours.\nJSON final : {"essentiel":"3 phrases","items":[{"topic":"","title":"","summary":"","url":"","source":""}]}` }],
  });
  const text = res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  const parsed = extractJson<Omit<Digest, "date">>(text);
  const digest: Digest = { date: new Date().toISOString(), ...parsed };
  await kvSet("veille:last", digest);
  return digest;
}
