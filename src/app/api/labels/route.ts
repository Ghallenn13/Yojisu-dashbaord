import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { kvGet, kvSet } from "@/lib/store";
import { labelsFromFile, labelsFromInvoice, listInvoices, salePrice, type LabelDraft } from "@/lib/labels";

export const maxDuration = 120;

// Étiquettes boutique.
// GET  : factures disponibles (historique des prix) + brouillon en cours
// POST : JSON {supplier, invoice?} → depuis une facture déjà traitée ; formulaire avec "file" → depuis un PDF/photo
// PUT  : enregistre le brouillon modifié
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const [invoices, draft] = await Promise.all([
    connected.sheet() ? listInvoices().catch(() => []) : Promise.resolve([]),
    kvGet<LabelDraft | null>("labels:draft", null),
  ]);
  return NextResponse.json({ invoices: invoices.slice(0, 60), draft });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });
  try {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const { supplier, invoice } = (await req.json()) as { supplier?: string; invoice?: string };
      return NextResponse.json({ draft: await labelsFromInvoice(supplier, invoice) });
    }
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
    return NextResponse.json({ draft: await labelsFromFile(file) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Lecture impossible" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { draft } = (await req.json()) as { draft: LabelDraft };
  if (!draft || !Array.isArray(draft.labels)) return NextResponse.json({ error: "Données invalides" }, { status: 400 });
  draft.labels = draft.labels.map((l) => ({ ...l, prix: Number(l.prix) || salePrice(l) }));
  await kvSet("labels:draft", draft);
  return NextResponse.json({ ok: true });
}
