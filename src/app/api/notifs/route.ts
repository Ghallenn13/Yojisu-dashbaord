import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { kvSet } from "@/lib/store";
import { ALERT_LABELS, listNotifs } from "@/lib/push";

// La cloche : notifications (100 dernières), marquer lu / tout lu.
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const list = await listNotifs();
  return NextResponse.json({ notifs: list.slice(0, 100), unread: list.filter((n) => !n.read).length, labels: ALERT_LABELS });
}

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { id, all } = (await req.json().catch(() => ({}))) as { id?: string; all?: boolean };
  const list = await listNotifs();
  await kvSet("notifs", list.map((n) => (all || n.id === id ? { ...n, read: true } : n)));
  return NextResponse.json({ ok: true });
}
