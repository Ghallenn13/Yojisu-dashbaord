import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env";

let client: Anthropic | null = null;
export function claude(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: env.anthropicKey });
  return client;
}

/** Appel simple : renvoie le texte de la réponse. */
export async function ask(system: string, user: string, maxTokens = 2000): Promise<string> {
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });
  return res.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
}

/** Extrait le premier objet JSON d'un texte (les réponses peuvent contenir du texte autour). */
export function extractJson<T>(text: string): T {
  const start = text.search(/[[{]/);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  return JSON.parse(text.slice(start, end + 1)) as T;
}
