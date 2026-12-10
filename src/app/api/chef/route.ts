import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { ask, extractJson } from "@/lib/claude";
import { kvGet } from "@/lib/store";

export const maxDuration = 60;

type Idea = { name: string; description: string; time: string; ingredients: Array<{ item: string; qty: string }>; steps: string[]; allergens: string[] };
type Rated = { name: string; rating: number; comment: string };

// Chef IA : 3 propositions selon les contraintes, en tenant compte des notes passées.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });

  const c = (await req.json()) as { type: string; context?: string; ingredients: string; maxCost: string; time: string; style: string; avoid: string; extra: string };
  const rated = await kvGet<Rated[]>("chef:ideas", []);
  const memory = rated.filter((r) => r.rating).slice(-20).map((r) => `- ${r.name} : ${r.rating}/5 ${r.comment ? `(« ${r.comment} »)` : ""}`).join("\n");

  const system = `Tu es le chef créatif de Yojis'u, restaurant d'inspiration japonaise à Aix-en-Provence (cuisine simple le midi, izakaya, boutique-épicerie). Tu proposes des créations réalisables en service, avec des produits accessibles chez Metro ou Promocash. Réponds uniquement en JSON.`;
  const prompt = `Crée 3 propositions de type « ${c.type} ».
${c.context?.trim() ? `Ce que le chef a en tête (c'est la consigne principale, pars de là) :
« ${c.context.trim().slice(0, 2000)} »

` : ""}Si une contrainte ci-dessous n'est pas précisée, choisis toi-même ce qui sert le mieux l'idée. Propose 3 directions vraiment différentes.
Ingrédients à utiliser : ${c.ingredients || "libre"}
Coût matière maximum par portion : ${c.maxCost || "non précisé"}
Temps en service : ${c.time || "non précisé"}
Style : ${c.style || "Yojis'u"}
À éviter : ${c.avoid || "rien"}
Précisions : ${c.extra || "aucune"}

Ce que l'équipe a déjà noté (tiens-en compte) :
${memory || "(aucune note pour l'instant)"}

Format : [{"name":"","description":"","time":"","ingredients":[{"item":"","qty":""}],"steps":[""],"allergens":[""]}]`;

  try {
    const ideas = extractJson<Idea[]>(await ask(system, prompt, 3000));
    return NextResponse.json({ ideas: ideas.slice(0, 3) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Réponse illisible, réessaie." }, { status: 500 });
  }
}
