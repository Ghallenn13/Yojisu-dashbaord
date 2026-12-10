import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { ask, extractJson } from "@/lib/claude";
import { kvGet, kvSet } from "@/lib/store";
import type { StyleParams } from "@/lib/studio";

export const maxDuration = 30;

// Traduit la consigne d'un fond ou d'une retouche créé par le chat en réglages applicables à la photo.
// Le résultat est gardé dans le bouton : la traduction ne se fait qu'une fois.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });
  const { id } = (await req.json()) as { id: string };
  const presets = await kvGet<Array<{ id: string; kind: string; label: string; instruction: string; params?: StyleParams }>>("studio:presets", []);
  const p = presets.find((x) => x.id === id);
  if (!p) return NextResponse.json({ error: "Bouton introuvable" }, { status: 404 });
  if (p.params) return NextResponse.json({ params: p.params });

  const text = await ask(
    "Tu convertis une consigne de retouche photo produit en réglages JSON. Réponds uniquement en JSON.",
    `Consigne (${p.kind}) : « ${p.instruction} » (nom du bouton : ${p.label}).
Réponds avec : {"bg":{"type":"none|solid|linear|radial","colors":["#hex","#hex"]},"shadow":"none|soft|strong","brightness":1,"contrast":1,"saturation":1,"warmth":0}
- bg : seulement pour un fond ("none" pour une retouche) ; radial = centre clair vers bords, linear = haut vers bas ; 1 couleur pour solid, 2 sinon.
- brightness, contrast, saturation : facteurs autour de 1 (0.8 à 1.3) ; warmth : -20 à 20 (réchauffe si positif).`,
    400,
  );
  const params = extractJson<StyleParams>(text);
  await kvSet("studio:presets", presets.map((x) => (x.id === id ? { ...x, params } : x)));
  return NextResponse.json({ params });
}
