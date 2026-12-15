"use client";
import { useState } from "react";

export default function LoginForm({ passwordOnly }: { passwordOnly: boolean }) {
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, password }) });
    if (r.ok) location.href = "/";
    else { setErr((await r.json()).error ?? "Erreur"); setBusy(false); }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm flex flex-col gap-4 rounded-2xl border border-line bg-panel p-8">
        <div>
          <div className="font-serif text-4xl font-bold text-gold">Yojis&apos;u</div>
          <div className="text-[11px] tracking-[3px] text-muted">HUB</div>
        </div>
        {!passwordOnly && <label className="flex flex-col gap-1.5 text-xs text-muted">Identifiant
          <input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" required className="rounded-lg border border-line-2 bg-bg px-3 py-3 text-sm text-ink" />
        </label>}
        <label className="flex flex-col gap-1.5 text-xs text-muted">Mot de passe
          <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="rounded-lg border border-line-2 bg-bg px-3 py-3 text-sm text-ink" />
        </label>
        {err && <div className="text-sm text-[var(--red)]" role="alert">{err}</div>}
        <button disabled={busy} className="rounded-xl bg-gold text-bg font-semibold min-h-12">{busy ? "Vérification…" : "Entrer"}</button>
      </form>
    </main>
  );
}
