import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { ALERT_LABELS, listSubs, notifyOne, publicKey, saveSubs, type AlertType, type Sub } from "@/lib/push";

const DEFAULT_PREFS: Record<AlertType, boolean> = { prix: true, hebdo: true, contrats: true, caisse: true, signaux: true, experiences: true, journal: false };

/** Clé publique + réglages de cet appareil (?endpoint=). */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const endpoint = new URL(req.url).searchParams.get("endpoint");
  const subs = await listSubs();
  const me = endpoint ? subs.find((s) => s.endpoint === endpoint) ?? null : null;
  return NextResponse.json({ publicKey: await publicKey(), labels: ALERT_LABELS, device: me && { label: me.label, prefs: me.prefs, threshold: me.threshold }, devices: subs.map((s) => ({ label: s.label, createdAt: s.createdAt })) });
}

/** action: subscribe | update | unsubscribe | test */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const subs = await listSubs();
  const i = subs.findIndex((s) => s.endpoint === b.endpoint);
  if (b.action === "subscribe") {
    if (!b.subscription?.endpoint || !b.subscription?.keys) return NextResponse.json({ error: "Abonnement invalide" }, { status: 400 });
    const s: Sub = { endpoint: b.subscription.endpoint, keys: b.subscription.keys, label: String(b.label || "Appareil").slice(0, 60), user: user.id, createdAt: new Date().toISOString(), prefs: { ...DEFAULT_PREFS, ...(i >= 0 ? subs[i].prefs : {}) }, threshold: i >= 0 ? subs[i].threshold : 5 };
    if (i >= 0) subs[i] = s; else subs.push(s);
    await saveSubs(subs);
    return NextResponse.json({ ok: true, device: { label: s.label, prefs: s.prefs, threshold: s.threshold } });
  }
  if (i < 0) return NextResponse.json({ error: "Appareil non abonné" }, { status: 404 });
  if (b.action === "update") {
    if (b.prefs) subs[i].prefs = { ...subs[i].prefs, ...b.prefs };
    if (b.threshold !== undefined) subs[i].threshold = Math.min(50, Math.max(1, Number(b.threshold) || 5));
    await saveSubs(subs);
    return NextResponse.json({ ok: true, device: { label: subs[i].label, prefs: subs[i].prefs, threshold: subs[i].threshold } });
  }
  if (b.action === "unsubscribe") {
    subs.splice(i, 1);
    await saveSubs(subs);
    return NextResponse.json({ ok: true });
  }
  if (b.action === "test") {
    try { await notifyOne(b.endpoint, "Yojis'u Hub", "Les notifications fonctionnent sur cet appareil."); return NextResponse.json({ ok: true }); }
    catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Envoi impossible" }, { status: 500 }); }
  }
  return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
}
