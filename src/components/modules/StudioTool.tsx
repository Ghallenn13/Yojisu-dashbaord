"use client";
import { useEffect, useRef, useState } from "react";
import { useHub } from "../HubContext";
import { btnGold, btnLine, getJson, input, pill, sendJson } from "../ui";

type Preset = { id: string; kind: "fond" | "retouche"; label: string; instruction: string; createdBy?: string };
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
  const [images, setImages] = useState<string[]>([]);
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
      setImages(d.images); setSheet(d.sheet); if (d.warning) setMsg(d.warning);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Erreur"); }
    finally { setBusy(false); }
  }

  function fromDevice(files: FileList | null) {
    if (!files) return;
    setImages((prev) => [...Array.from(files).map((f) => URL.createObjectURL(f)), ...prev]);
  }

  async function removePreset(id: string) {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    await sendJson("/api/kv", "PUT", { key: "studio:presets", value: next });
  }

  const toggle = (id: string) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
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
          <div className="text-sm font-semibold mb-2">Photos ({images.length})</div>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {images.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt={`Photo ${i + 1}`} className="aspect-square w-full object-cover rounded-lg bg-[#e8dcc6]" />
            ))}
          </div>
          {images.length > 0 && <p className="text-xs text-muted mt-2">Traitement photo (fond {all.find((p) => chosen.includes(p.id) && p.kind === "fond")?.label ?? "—"}) : branché à l&apos;étape suivante, avec le même rendu que tes photos CNB.</p>}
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
