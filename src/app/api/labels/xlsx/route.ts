import { getUser } from "@/lib/session";
import { kvGet } from "@/lib/store";
import { buildLabelsXlsx } from "@/lib/labelsXlsx";
import { rememberLabels, type LabelDraft } from "@/lib/labels";

// Télécharge les étiquettes du brouillon (lignes cochées « boutique ») au format du modèle Excel.
export async function GET() {
  const user = await getUser();
  if (!user) return new Response("Non connecté", { status: 401 });
  const draft = await kvGet<LabelDraft | null>("labels:draft", null);
  const labels = (draft?.labels ?? []).filter((l) => l.boutique);
  if (!labels.length) return new Response("Aucune étiquette à générer", { status: 400 });
  const buf = await buildLabelsXlsx(labels);
  // Chaque étiquette téléchargée rejoint la bibliothèque, pour la ressortir plus tard par son nom.
  await rememberLabels(draft!).catch(() => {});
  const name = `Etiquettes ${(draft?.title ?? "boutique").replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim()}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="etiquettes.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
