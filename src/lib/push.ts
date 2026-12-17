// Notifications sur le téléphone (Web Push). Les clés de signature sont créées une fois et gardées dans le stockage.
import webpush, { type PushSubscription } from "web-push";
import { kvGet, kvSet } from "./store";

export type AlertType = "prix" | "hebdo" | "contrats" | "caisse" | "signaux" | "experiences" | "journal";
export const ALERT_LABELS: Record<AlertType, string> = {
  prix: "Hausses de prix fournisseurs",
  hebdo: "Bilan de la semaine (lundi matin)",
  contrats: "Contrats à résilier bientôt",
  caisse: "Caisse non clôturée",
  signaux: "Signaux faibles (tendances repérées)",
  experiences: "Verdicts du carnet d'expériences",
  journal: "Journal de bord du matin",
};
// Ce qui part sur le téléphone sans réglage particulier (le journal reste dans la cloche).
const PUSH_DEFAULT: Record<AlertType, boolean> = { prix: true, hebdo: true, contrats: true, caisse: true, signaux: true, experiences: true, journal: false };

// ---------- centre de notifications (la cloche) ----------
export type Notif = { id: string; at: string; type: AlertType; title: string; body: string; url: string; read: boolean };
export const listNotifs = () => kvGet<Notif[]>("notifs", []);
export async function addNotif(type: AlertType, title: string, body: string, url = "/"): Promise<void> {
  const list = await listNotifs();
  await kvSet("notifs", [{ id: crypto.randomUUID(), at: new Date().toISOString(), type, title, body, url, read: false }, ...list].slice(0, 300));
}
export type Sub = {
  endpoint: string; keys: PushSubscription["keys"]; label: string; user: string; createdAt: string;
  prefs: Record<AlertType, boolean>; threshold: number; // seuil de hausse de prix en %
};

async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  let k = await kvGet<{ publicKey: string; privateKey: string } | null>("push:vapid", null);
  if (!k) { k = webpush.generateVAPIDKeys(); await kvSet("push:vapid", k); }
  webpush.setVapidDetails("mailto:admin@yojisu.com", k.publicKey, k.privateKey);
  return k;
}
export const publicKey = async () => (await vapid()).publicKey;
export const listSubs = () => kvGet<Sub[]>("push:subs", []);
export const saveSubs = (s: Sub[]) => kvSet("push:subs", s);

/** Range la notification dans la cloche, puis l'envoie aux appareils abonnés à ce type. Retire les abonnements expirés. */
export async function notify(type: AlertType, title: string, body: string, url = "/", filter?: (s: Sub) => boolean): Promise<number> {
  if (!filter) await addNotif(type, title, body, url).catch(() => {});
  await vapid();
  const subs = await listSubs();
  const dead: string[] = [];
  let sent = 0;
  for (const s of subs) {
    if ((s.prefs?.[type] ?? PUSH_DEFAULT[type]) === false || (filter && !filter(s))) continue;
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url, tag: type }), { TTL: 86400 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) dead.push(s.endpoint);
    }
  }
  if (dead.length) await saveSubs(subs.filter((s) => !dead.includes(s.endpoint)));
  return sent;
}

export async function notifyOne(endpoint: string, title: string, body: string, url = "/") {
  await vapid();
  const s = (await listSubs()).find((x) => x.endpoint === endpoint);
  if (!s) throw new Error("Appareil non abonné");
  await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url, tag: "test" }));
}
