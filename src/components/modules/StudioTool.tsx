"use client";
import { useEffect, useRef, useState } from "react";
import { useHub } from "../HubContext";
import { btnGold, btnLine, getJson, input, pill, sendJson } from "../ui";
import { BASE_PARAMS, type StyleParams } from "@/lib/studio";

type Preset = { id: string; kind: "fond" | "retouche"; label: string; instruction: string; createdBy?: string; params?: StyleParams };
type Photo = { src: string; name: string; selected: boolean };
type Result = { name: string; before: string; url: string; blob: Blob };
type Sheet = Record<string, string>;

// Fonds et retouches de base. Ceux créés par la conversation s'ajoutent à la liste.
const BASE: Preset[] = [
  { id: "beige", kind: "fond", label: "Beige dégradé", instruction: "Fond beige grisé chaud, léger dégradé, ombres visibles (style photo produit studio)." },
  { id: "blanc", kind: "fond", label: "Blanc", instruction: "Fond blanc pur, ombre douce." },
  { id: "detour", kind: "retouche", label: "Détourage", instruction: "Détourer l'objet proprement." },
  { id: "ombre", kind: "retouche", label: "Ombre douce", instruction: "Ajouter une ombre portée douce sous l'objet." },
];

export default function StudioTool() {
  const hub = useHub();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [images, setImages] = useState<Photo[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [chosen, setChosen] = useState<string[]>(["beige", "detour", "ombre"]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { getJson<{ value: Preset[] }>("/api/kv?key=studio:presets").then((d) => setPresets(d.value)).catch(() => {}); }, [hub.refreshKey.studio]);
  const all = [...BASE, ...presets];

  async function importLink() {
    setBusy(true); setMsg(null);
    try {
      const d = await sendJson<{ images: string[]; sheet: Sheet | null; warning?: string }>("/api/studio/import", "POST", { url });
      // Les photos du site passent par le Hub pour pouvoir être retravaillées.
      setImages(d.images.map((u, i) => ({ src: `/api/studio/image?url=${encodeURIComponent(u)}`, name: `${(d.sheet?.title ?? "produit").slice(0, 40)} ${i + 1}`, selected: true })));
      setSheet(d.sheet); if (d.warning) setMsg(d.warning);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(false); }
  }

  function fromDevice(files: FileList | null) {
    if (!files) return;
    setImages((prev) => [...Array.from(files).map((f) => ({ src: URL.createObjectURL(f), name: f.name.replace(/\.[^.]+$/, ""), selected: true })), ...prev]);
  }

  async function removePreset(id: string) {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    await sendJson("/api/kv", "PUT", { key: "studio:presets", value: next });
  }

  // Un seul fond à la fois ; les retouches se cumulent.
  const toggle = (id: string) => {
    const p = all.find((x) => x.id === id);
    if (chosen.includes(id)) return setChosen(chosen.filter((x) => x !== id));
    const others = p?.kind === "fond" ? chosen.filter((x) => all.find((y) => y.id === x)?.kind !== "fond") : chosen;
    setChosen([...others, id]);
  };

  async function paramsOf(p: Preset): Promise<StyleParams> {
    if (BASE_PARAMS[p.id]) return BASE_PARAMS[p.id];
    if (p.params) return p.params;
    const d = await sendJson<{ params: StyleParams }>("/api/studio/style", "POST", { id: p.id });
    setPresets((list) => list.map((x) => (x.id === p.id ? { ...x, params: d.params } : x)));
    return d.params;
  }

  const selected = images.filter((i) => i.selected);
  async function run() {
    setMsg(null); setResults([]);
    try {
      const { processPhoto } = await import("@/lib/studio");
      const styles = await Promise.all(all.filter((p) => chosen.includes(p.id)).map(paramsOf));
      const out: Result[] = [];
      for (let i = 0; i < selected.length; i++) {
        setProgress(i === 0 ? "Chargement du détourage… (la 1re fois, environ 85 Mo à télécharger, ensuite c'est gardé)" : `Photo ${i + 1} / ${selected.length}…`);
        const blob = await processPhoto(selected[i].src, styles, (pct) => setProgress(`Chargement du détourage… ${pct} % (1re fois seulement)`));
        setProgress(`Photo ${i + 1} / ${selected.length}…`);
        out.push({ name: selected[i].name, before: selected[i].src, url: URL.createObjectURL(blob), blob });
        setResults([...out]);
      }
    } catch (e) {
      setMsg(e instanceof Error ? `Traitement impossible : ${e.message}` : "Traitement impossible");
    } finally { setProgress(null); }
  }

  const ext = (b: Blob) => (b.type === "image/png" ? "png" : "jpg");
  const safe = (n: string) => n.replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim() || "photo";
  function save(r: Result) {
    const a = document.createElement("a"); a.href = r.url; a.download = `${safe(r.name)}.${ext(r.blob)}`; a.click();
  }
  async function saveAll() {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    results.forEach((r, i) => zip.file(`${String(i + 1).padStart(2, "0")} ${safe(r.name)}.${ext(r.blob)}`, r.blob));
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "photos Yojisu.zip"; a.click();
  }
  // Retouche avec Gemini (abonnement de Raphaël, sans API) : consigne copiée + Gemini ouvert dans un onglet.
  const geminiPrompt = () => {
    const picked = all.filter((p) => chosen.includes(p.id));
    return [
      "Retouche cette photo produit pour la boutique en ligne du restaurant japonais Yojis'u.",
      "Garde l'objet exactement tel qu'il est : même forme, mêmes couleurs, mêmes motifs, même texte éventuel. Ne rien inventer ni ajouter.",
      ...picked.map((p) => `- ${p.instruction}`),
      "Cadrage carré 1:1, objet centré avec de la marge autour, lumière douce de studio, rendu photo réaliste, aucun texte ni logo ajouté.",
    ].join("\n");
  };
  // Gemini dans Chrome (panneau latéral, compte admin) : on copie la consigne, Raphaël la colle dans le panneau.
  async function copyGemini() {
    try { await navigator.clipboard.writeText(geminiPrompt()); setMsg("Consigne copiée. Ouvre Gemini avec le bouton Gemini en haut à droite de Chrome, colle la consigne (Ctrl+V), glisse ta photo et envoie. Télécharge le résultat puis remets-le ici avec « Depuis l'ordi ou le téléphone »."); }
    catch { setMsg("Copie impossible : sélectionne la consigne ci-dessous et copie-la à la main."); }
  }
  async function downloadOriginals() {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    await Promise.all(selected.map(async (im, i) => {
      const blob = await (await fetch(im.src)).blob();
      zip.file(`${String(i + 1).padStart(2, "0")} original.${ext(blob)}`, blob);
    }));
    const blob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "originaux Yojisu.zip"; a.click();
  }
  const field = (k: string, l: string, rows = 1) => (
    <label className="flex flex-col gap-1 text-xs text-muted">{l}
      {rows > 1
        ? <textarea rows={rows} value={sheet?.[k] ?? ""} onChange={(e) => setSheet({ ...(sheet ?? {}), [k]: e.target.value })} className={input} />
        : <input value={sheet?.[k] ?? ""} onChange={(e) => setSheet({ ...(sheet ?? {}), [k]: e.target.value })} className={input} />}
    </label>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 items-end">
        <label className="flex-[3] min-w-72 flex flex-col gap-1 text-sm font-semibold">Importer depuis le site d&apos;un fournisseur
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Colle le lien de la page produit (ex. CNB Oriental)" className={input + " font-normal"} />
        </label>
        <button onClick={importLink} disabled={!url || busy} className={btnGold}>{busy ? "Récupération…" : "Récupérer photos et textes"}</button>
        <button onClick={() => fileRef.current?.click()} className={btnLine}>Depuis l&apos;ordi ou le téléphone</button>
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => fromDevice(e.target.files)} />
      </div>
      {msg && <div className="text-xs text-muted">{msg}</div>}

      <div className="flex flex-col gap-2">
        {(["fond", "retouche"] as const).map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-1.5">
            <span className="w-20 text-xs text-muted">{k === "fond" ? "Fonds" : "Retouches"}</span>
            {all.filter((p) => p.kind === k).map((p) => (
              <span key={p.id} className="inline-flex items-center">
                <button onClick={() => toggle(p.id)} title={p.instruction} aria-pressed={chosen.includes(p.id)} className={pill(chosen.includes(p.id))}>
                  {p.createdBy === "chat" && <span aria-hidden className="inline-block size-1.5 rounded-full bg-[#e0614a] mr-1.5 align-middle" />}{p.label}
                </button>
                {p.createdBy === "chat" && <button onClick={() => removePreset(p.id)} aria-label={`Supprimer ${p.label}`} className="text-muted text-xs px-1">×</button>}
              </span>
            ))}
          </div>
        ))}
        <p className="text-xs text-muted">Point rouge = créé depuis la conversation (« ajoute un fond nappe indigo »). Il reste ensuite en bouton.</p>
      </div>

      <div className="flex flex-wrap gap-4">
        <div className="flex-[2] min-w-72">
          <div className="flex items-center gap-3 mb-2">
            <span className="text-sm font-semibold">Photos ({selected.length} / {images.length} sélectionnées)</span>
            {images.length > 0 && <span className="text-xs text-muted">clique une photo pour l&apos;inclure ou l&apos;exclure (ex. photos de mise en scène)</span>}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {images.map((im, i) => (
              <button key={i} onClick={() => setImages(images.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x)))} aria-pressed={im.selected} aria-label={`${im.selected ? "Exclure" : "Inclure"} la photo ${i + 1}`} className={`relative rounded-lg overflow-hidden border-2 ${im.selected ? "border-gold" : "border-transparent opacity-40"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={im.src} alt="" className="aspect-square w-full object-cover bg-[#e8dcc6]" />
                {im.selected && <span className="absolute top-1 right-1 size-5 rounded-full bg-gold text-bg text-xs font-bold grid place-items-center" aria-hidden>✓</span>}
              </button>
            ))}
          </div>
          {images.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 mt-3">
              <button onClick={run} disabled={!selected.length || !!progress} className={btnGold + " disabled:opacity-50"}>
                {progress ? "Traitement en cours…" : `Traiter ${selected.length} photo${selected.length > 1 ? "s" : ""}`}
              </button>
              <button onClick={copyGemini} disabled={!selected.length} className={btnLine} title={geminiPrompt()}>Copier la consigne pour Gemini</button>
              {selected.some((im) => !im.src.startsWith("blob:") && !im.src.startsWith("data:")) && <button onClick={downloadOriginals} className="text-xs text-gold underline underline-offset-2">Télécharger les originaux</button>}
              <span className="text-xs text-muted">Fond : {all.find((p) => chosen.includes(p.id) && p.kind === "fond")?.label ?? "aucun (détourage transparent)"} · retouches : {all.filter((p) => chosen.includes(p.id) && p.kind === "retouche").map((p) => p.label).join(", ") || "aucune"}</span>
            </div>
          )}
          {progress && <p className="text-xs text-gold mt-2" role="status">{progress}</p>}
          {results.length > 0 && (
            <div className="mt-4 flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold">Résultat</span>
                <button onClick={saveAll} className={btnLine}>Tout télécharger (.zip)</button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {results.map((r, i) => (
                  <figure key={i} className="flex flex-col gap-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.url} alt={`Résultat ${r.name}`} className="w-full aspect-square object-contain rounded-lg bg-[repeating-conic-gradient(#ddd_0_25%,#fff_0_50%)] [background-size:16px_16px]" />
                    <figcaption className="flex items-center gap-2 text-xs"><span className="flex-1 truncate text-ink-2">{r.name}</span><button onClick={() => save(r)} className="text-gold">Télécharger</button></figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex-1 min-w-72 flex flex-col gap-2">
          <div className="text-sm font-semibold">Fiche produit pour le site</div>
          {field("title", "Titre")}
          {field("description", "Description", 5)}
          <div className="grid grid-cols-2 gap-2">{field("ean", "EAN")}{field("dimensions", "Dimensions")}{field("material", "Matière")}{field("origin", "Origine")}</div>
          {field("seo", "Mots-clés SEO")}
          <button className={btnGold} disabled={!sheet} onClick={() => navigator.clipboard.writeText(`${sheet?.title}\n\n${sheet?.description}\n\nEAN : ${sheet?.ean}\nDimensions : ${sheet?.dimensions}`)}>Copier pour le site</button>
        </div>
      </div>
    </div>
  );
}
