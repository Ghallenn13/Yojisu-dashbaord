"use client";
import { useEffect, useState } from "react";
import { btnGold, getJson, sendJson } from "../ui";

type Device = { label: string; prefs: Record<string, boolean>; threshold: number };
type Info = { publicKey: string; labels: Record<string, string>; device: Device | null; devices: Array<{ label: string; createdAt: string }> };

const b64ToBytes = (b64: string) => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const guessLabel = () => {
  const ua = navigator.userAgent;
  return /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Téléphone Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "PC Windows" : "Appareil";
};

export default function NotificationsPanel() {
  const [info, setInfo] = useState<Info | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ios = typeof navigator !== "undefined" && /iPhone|iPad/.test(navigator.userAgent);
  const standalone = typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

  const load = async (ep: string | null) => setInfo(await getJson<Info>(`/api/push${ep ? `?endpoint=${encodeURIComponent(ep)}` : ""}`));

  useEffect(() => {
    (async () => {
      let ep: string | null = null;
      if (supported) {
        const reg = await navigator.serviceWorker.getRegistration();
        ep = (await reg?.pushManager.getSubscription())?.endpoint ?? null;
      }
      setEndpoint(ep);
      await load(ep).catch(() => setMsg("Impossible de charger les réglages."));
    })();
  }, [supported]);

  const enable = async () => {
    if (!info) return;
    setBusy(true); setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setMsg("Notifications refusées. Autorise-les dans les réglages du navigateur."); return; }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.publicKey) }));
      await sendJson("/api/push", "POST", { action: "subscribe", subscription: sub.toJSON(), label: guessLabel() });
      setEndpoint(sub.endpoint);
      await load(sub.endpoint);
      setMsg("Notifications activées sur cet appareil.");
    } catch (e) { setMsg(e instanceof Error ? e.message : "Activation impossible."); }
    finally { setBusy(false); }
  };

  const update = async (patch: Partial<Device>) => {
    if (!endpoint) return;
    const r = await sendJson<{ device: Device }>("/api/push", "POST", { action: "update", endpoint, ...patch });
    setInfo((i) => (i ? { ...i, device: r.device } : i));
  };

  const disable = async () => {
    if (!endpoint) return;
    setBusy(true);
    try {
      await sendJson("/api/push", "POST", { action: "unsubscribe", endpoint });
      const reg = await navigator.serviceWorker.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
      setEndpoint(null); await load(null); setMsg("Notifications coupées sur cet appareil.");
    } finally { setBusy(false); }
  };

  const test = async () => {
    setMsg("");
    try { await sendJson("/api/push", "POST", { action: "test", endpoint }); setMsg("Notification de test envoyée."); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Envoi impossible."); }
  };

  const d = info?.device;
  return (
    <section className="rounded-xl border border-line p-4 flex flex-col gap-3 lg:col-span-3">
      <h3 className="text-sm font-semibold">Notifications sur le téléphone</h3>
      {!supported ? (
        <p className="text-xs text-ink-2">{ios && !standalone ? "Sur iPhone : ajoute d'abord l'app à l'écran d'accueil (Safari › Partager › « Sur l'écran d'accueil »), ouvre-la depuis l'icône, puis reviens ici." : "Ce navigateur ne gère pas les notifications."}</p>
      ) : !d ? (
        <div className="flex flex-col gap-2 items-start">
          <p className="text-xs text-ink-2">Chaque matin vers 6 h, le Hub vérifie les hausses de prix, les contrats et la clôture de caisse, et t&apos;envoie une notification s&apos;il y a quelque chose. Le lundi, tu reçois aussi le bilan de la semaine.</p>
          <button className={btnGold} disabled={busy || !info} onClick={enable}>{busy ? "Activation…" : "Activer sur cet appareil"}</button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2">
          {Object.entries(info!.labels).map(([k, label]) => (
            <label key={k} className="flex items-center justify-between gap-3 py-1 text-sm min-h-11">
              <span>{label}</span>
              <input type="checkbox" className="size-5 accent-[var(--gold)]" checked={d.prefs[k] ?? k !== "journal"} onChange={(e) => update({ prefs: { ...d.prefs, [k]: e.target.checked } })} />
            </label>
          ))}
          <label className="flex items-center justify-between gap-3 py-1 text-sm min-h-11">
            <span>Prévenir à partir d&apos;une hausse de</span>
            <span className="flex items-center gap-1"><input type="number" min={1} max={50} value={d.threshold} onChange={(e) => update({ threshold: Number(e.target.value) })} className="w-16 rounded-md border border-line bg-transparent px-2 py-1 text-right" aria-label="Seuil de hausse en pourcentage" /> %</span>
          </label>
          <div className="flex gap-2 sm:col-span-2 pt-1">
            <button className={btnGold} onClick={test}>Envoyer un test</button>
            <button className="rounded-lg border border-line px-3 py-2 text-sm text-ink-2 hover:text-ink" disabled={busy} onClick={disable}>Couper sur cet appareil</button>
          </div>
        </div>
      )}
      {info && info.devices.length > 0 && <p className="text-[11px] text-muted">Appareils abonnés : {info.devices.map((x) => x.label).join(", ")}</p>}
      {msg && <p className="text-xs text-ink-2" role="status">{msg}</p>}
    </section>
  );
}
