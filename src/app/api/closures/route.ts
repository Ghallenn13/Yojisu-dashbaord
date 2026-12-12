import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { listClosures, saveClosures } from "@/lib/closures";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function GET() {
  if (!(await getUser())) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  return NextResponse.json({ closures: await listClosures() });
}

/** Remplace la liste des fermetures. */
export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (user.role === "comptable") return NextResponse.json({ error: "Non autorisé" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { closures?: Array<Record<string, unknown>> };
  const list = (b.closures ?? [])
    .map((c) => ({ id: String(c.id || crypto.randomUUID()), from: String(c.from ?? ""), to: String(c.to || c.from || ""), label: String(c.label ?? "").slice(0, 60) }))
    .filter((c) => ISO.test(c.from) && ISO.test(c.to))
    .map((c) => (c.to < c.from ? { ...c, from: c.to, to: c.from } : c));
  await saveClosures(list);
  return NextResponse.json({ closures: await listClosures() });
}
