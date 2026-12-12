"use client";
import { useEffect, useState } from "react";
import { btnGold, getJson } from "../ui";
import NotificationsPanel from "./NotificationsPanel";
import ClosuresPanel from "./ClosuresPanel";

type Status = { me: { id: string; role: string }; users: Array<{ id: string; role: string }>; connections: Record<string, boolean>; model: string };
type BIPEvent = Event & { prompt: () => Promise<void> };

const LABELS: Record<string, string> = { claude: "Claude · API", zelty: "Zelty · caisse", supabase: "Supabase · base de données", drive: "Google Drive · dépôt des factures", sheet: "Feuille des factures (onglet Lignes)" };

export default function SettingsTool() {
  const [s, setS] = useState<Status | null>(null);
  const [install, setInstall] = useState<BIPEvent | null>(null);

  useEffect(() => {
    getJson<Status>("/api/status").then(setS).catch(() => {});
    const h = (e: Event) => { e.preventDefault(); setInstall(e as BIPEvent); };
    window.addEventListener("beforeinstallprompt", h);
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);

  if (!s) return <div className="text-xs text-muted">Chargement…</div>;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section className="rounded-xl border border-line p-4">
        <h3 className="text-sm font-semibold mb-3">Connexions</h3>
        {Object.entries(s.connections).map(([k, v]) => (
          <div key={k} className="flex justify-between py-1.5 text-sm"><span>{LABELS[k] ?? k}</span><span className={v ? "text-[var(--green)]" : "text-muted"}>{v ? "connecté" : "à configurer"}</span></div>
        ))}
        <p className="text-xs text-muted mt-2">Modèle : {s.model}. Les clés se règlent dans Vercel (variables d&apos;environnement).</p>
      </section>
      <section className="rounded-xl border border-line p-4">
        <h3 className="text-sm font-semibold mb-3">Utilisateurs & rôles</h3>
        {s.users.map((u) => <div key={u.id} className="flex justify-between py-1.5 text-sm"><span>{u.id}</span><span className="text-muted">{u.role}</span></div>)}
        <p className="text-xs text-muted mt-2">admin : tout · direction : tout sauf paramètres · comptable : accueil, ventes, achats, stocks.</p>
      </section>
      <section className="rounded-xl border border-line p-4 flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Installer l&apos;app</h3>
        <p className="text-xs text-ink-2">Windows, Mac, Android : bouton ci-dessous (Chrome ou Edge). iPhone : Safari › Partager › « Sur l&apos;écran d&apos;accueil ».</p>
        <button className={btnGold} disabled={!install} onClick={() => install?.prompt()}>{install ? "Installer sur cet appareil" : "Déjà installée ou navigateur non compatible"}</button>
      </section>
      <ClosuresPanel />
      <NotificationsPanel />
    </div>
  );
}
