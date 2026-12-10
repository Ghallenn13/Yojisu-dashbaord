import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { uploadToInbox } from "@/lib/connectors/google";

// Dépôt d'une facture ou d'un BL : le fichier part dans « A traiter »,
// puis tes scripts existants le lisent, le renomment, le classent et le rapprochent.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.drive()) return NextResponse.json({ error: "Google Drive n'est pas encore connecté." }, { status: 503 });

  const form = await req.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });

  const done: Array<{ name: string; link?: string }> = [];
  for (const f of files) {
    if (f.size > 4 * 1024 * 1024) return NextResponse.json({ error: `${f.name} dépasse 4 Mo : envoie-le en PDF ou en photo plus légère.` }, { status: 413 });
    const up = await uploadToInbox(f.name, f.type || "application/octet-stream", Buffer.from(await f.arrayBuffer()));
    done.push({ name: f.name, link: up.link });
  }
  return NextResponse.json({ uploaded: done });
}
