import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected, env } from "@/lib/env";
import { parseUsers } from "@/lib/auth";
import { kvSet } from "@/lib/store";

// État des connexions (page Paramètres). Ne renvoie jamais les clés elles-mêmes.
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  let storage = "ok";
  try { await kvSet("ping", Date.now()); } catch (e) { storage = e instanceof Error ? e.message : String(e); }
  return NextResponse.json({
    me: user,
    storage,
    users: user.role === "admin" ? parseUsers(env.users).map((u) => ({ id: u.id, role: u.role })) : [],
    connections: {
      claude: connected.claude(), zelty: connected.zelty(), supabase: connected.supabase(), drive: connected.drive(), sheet: connected.sheet(),
    },
    model: env.anthropicModel,
  });
}
