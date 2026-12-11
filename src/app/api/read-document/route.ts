import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { readContract, readInvoice } from "@/lib/readDocument";

export const maxDuration = 120;

// Lit un contrat ou une facture déposé (PDF ou photo) et renvoie les champs à vérifier avant d'enregistrer.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ error: "Clé API Claude non configurée." }, { status: 503 });
  const form = await req.formData();
  const file = form.get("file");
  const kind = String(form.get("kind") ?? "");
  if (!(file instanceof File)) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
  if (file.size > 4_000_000) return NextResponse.json({ error: "Fichier trop lourd (4 Mo maximum)" }, { status: 413 });
  try {
    if (kind === "contract") return NextResponse.json({ contract: await readContract(file) });
    if (kind === "invoice") return NextResponse.json({ invoice: await readInvoice(file) });
    return NextResponse.json({ error: "Type de document inconnu" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? `Lecture impossible : ${e.message}` : "Lecture impossible" }, { status: 500 });
  }
}
