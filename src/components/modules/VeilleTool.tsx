"use client";
import { useEffect, useState } from "react";
import { btnGold, btnLine, getJson, input, sendJson } from "../ui";

type Digest = { date: string; essentiel: string; items: Array<{ topic: string; title: string; summary: string; url: string; source: string }> };

export default function VeilleTool() {
  const [digest, setDigest] = useState<Digest | null>(null);
  const [topics, setTopics] = useState<string[]>([]);
  const [newTopic, setNewTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { getJson<{ digest: Digest | null; topics: string[] }>("/api/veille").then((d) => { setDigest(d.digest); setTopics(d.topics); }).catch(() => {}); }, []);

  async function run(nextTopics = topics) {
    setBusy(true); setErr(null);
    try { const d = await sendJson<{ digest: Digest; topics: string[] }>("/api/veille", "POST", { topics: nextTopics }); setDigest(d.digest); setTopics(d.topics); }
    catch (e) { setErr(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-wrap gap-4">
      <div className="flex-1 min-w-64 max-w-xs flex flex-col gap-2">
        <div className="text-sm font-semibold">Mes sujets</div>
        {topics.map((t) => (
          <div key={t} className="flex gap-2 text-sm items-start"><span className="flex-1">{t}</span><button aria-label={`Retirer ${t}`} className="text-muted text-xs" onClick={() => setTopics(topics.filter((x) => x !== t))}>×</button></div>
        ))}
        <div className="flex gap-2"><input value={newTopic} onChange={(e) => setNewTopic(e.target.value)} placeholder="Nouveau sujet" aria-label="Nouveau sujet" className={input + " flex-1 min-w-0"} /><button className={btnLine} onClick={() => { if (newTopic.trim()) { setTopics([...topics, newTopic.trim()]); setNewTopic(""); } }}>+</button></div>
        <button onClick={() => run()} disabled={busy} className={btnGold}>{busy ? "Recherche en cours…" : "Lancer la veille maintenant"}</button>
        <p className="text-xs text-muted">La veille automatique du matin se règle à la mise en ligne (tâche planifiée).</p>
        {err && <div className="text-xs text-[var(--red)]">{err}</div>}
      </div>
      <div className="flex-[3] min-w-80 flex flex-col gap-3">
        {!digest && <div className="text-sm text-muted">Pas encore de veille. Lance-la pour obtenir le premier résumé.</div>}
        {digest && (
          <>
            <section className="rounded-xl border border-[#4a3f27] bg-gold-soft p-4">
              <div className="text-[11px] tracking-[2px] text-gold">L&apos;ESSENTIEL · {new Date(digest.date).toLocaleDateString("fr-FR")}</div>
              <p className="mt-2 text-[15px] leading-relaxed">{digest.essentiel}</p>
            </section>
            {digest.items.map((it, i) => (
              <article key={i} className="rounded-xl border border-line bg-bg p-4">
                <div className="flex gap-2 text-[11px]"><span className="rounded bg-line px-2 py-0.5">{it.topic}</span><span className="text-muted">{it.source}</span></div>
                <h3 className="mt-2 font-semibold">{it.title}</h3>
                <p className="text-sm text-ink-2 mt-1 leading-relaxed">{it.summary}</p>
                {it.url && <a href={it.url} target="_blank" rel="noreferrer" className="inline-block mt-2 text-xs text-gold">Lire la source</a>}
              </article>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
