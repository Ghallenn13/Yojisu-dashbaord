// Studio photo : détourage dans le navigateur (modèle ORMBG, licence Apache-2.0, export ONNX adapté au navigateur,
// via Transformers.js ; carte graphique si possible, sinon processeur)
// puis composition sur le fond choisi avec ombres. Rien n'est envoyé à un service payant.

export type StyleParams = {
  bg?: { type: "none" | "solid" | "linear" | "radial"; colors: string[] };
  shadow?: "none" | "soft" | "strong";
  brightness?: number; contrast?: number; saturation?: number; warmth?: number;
};

// Réglages des boutons de base (le beige reprend le rendu validé pour les photos CNB).
export const BASE_PARAMS: Record<string, StyleParams> = {
  beige: { bg: { type: "radial", colors: ["#F2EDE5", "#D7CCBE"] }, shadow: "strong" },
  blanc: { bg: { type: "solid", colors: ["#FFFFFF"] }, shadow: "soft" },
  detour: {},
  ombre: { shadow: "soft" },
};

type Cut = { toCanvas: () => HTMLCanvasElement | OffscreenCanvas };
type Pipe = (src: string) => Promise<Cut | Cut[]>;
const MODEL = "d30social/ormbg-ortweb";
const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
let gpuPipe: Promise<Pipe> | null = null;
let cpuPipe: Promise<Pipe> | null = null;
let gpuBroken = false;

async function makePipe(device: "webgpu" | "wasm", onProgress?: (pct: number) => void): Promise<Pipe> {
  const tf = await import(/* webpackIgnore: true */ LIB);
  const progress = (p: { status?: string; progress?: number }) => { if (p.status === "progress" && typeof p.progress === "number") onProgress?.(Math.round(p.progress)); };
  return tf.pipeline("background-removal", MODEL, { dtype: device === "webgpu" ? "fp16" : "fp32", device, progress_callback: progress }) as Promise<Pipe>;
}

/** Détoure : carte graphique (≈ 2 s par photo) si elle marche, sinon processeur (≈ 15 s par photo). */
async function cutout(src: string, onProgress?: (pct: number) => void): Promise<HTMLCanvasElement> {
  const run = async (p: Pipe) => { const out = await p(src); const r = Array.isArray(out) ? out[0] : out; return r.toCanvas() as HTMLCanvasElement; };
  if (!gpuBroken && typeof navigator !== "undefined" && "gpu" in navigator) {
    try {
      gpuPipe ??= makePipe("webgpu", onProgress);
      return await run(await gpuPipe);
    } catch {
      gpuBroken = true; gpuPipe = null;
    }
  }
  cpuPipe ??= makePipe("wasm", onProgress);
  try { return await run(await cpuPipe); } catch (e) { cpuPipe = null; throw e; }
}

const SIZE = 1600;

function alphaBox(c: CanvasRenderingContext2D, w: number, h: number) {
  const d = c.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function adjust(c: CanvasRenderingContext2D, w: number, h: number, p: StyleParams) {
  const b = p.brightness ?? 1, k = p.contrast ?? 1, s = p.saturation ?? 1, warm = p.warmth ?? 0;
  if (b === 1 && k === 1 && s === 1 && !warm) return;
  const img = c.getImageData(0, 0, w, h); const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], bl = d[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * bl;
    r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s;
    r = (r - 128) * k + 128; g = (g - 128) * k + 128; bl = (bl - 128) * k + 128;
    d[i] = Math.max(0, Math.min(255, r * b + warm)); d[i + 1] = Math.max(0, Math.min(255, g * b)); d[i + 2] = Math.max(0, Math.min(255, bl * b - warm));
  }
  c.putImageData(img, 0, 0);
}

/** Détoure une photo et la pose sur le fond choisi. Renvoie un fichier JPG (ou PNG transparent sans fond). */
export async function processPhoto(src: string, styles: StyleParams[], onProgress?: (pct: number) => void): Promise<Blob> {
  const cutCanvas = await cutout(src, onProgress);
  const cw = cutCanvas.width, ch = cutCanvas.height;
  const cc = cutCanvas.getContext("2d", { willReadFrequently: true })!;

  const p: StyleParams = Object.assign({}, ...styles.map((x) => ({ ...x, bg: x.bg && x.bg.type !== "none" ? x.bg : undefined })));
  const bg = styles.map((x) => x.bg).filter((x) => x && x.type !== "none").pop();
  const shadow = styles.some((x) => x.shadow === "strong") ? "strong" : styles.some((x) => x.shadow === "soft") ? "soft" : "none";
  adjust(cc, cw, ch, p);

  const box = alphaBox(cc, cw, ch);
  const out = document.createElement("canvas");
  out.width = SIZE; out.height = SIZE;
  const o = out.getContext("2d")!;

  // Fond
  if (bg) {
    const [a, b = a] = bg.colors;
    if (bg.type === "solid") o.fillStyle = a;
    else if (bg.type === "linear") { const g = o.createLinearGradient(0, 0, 0, SIZE); g.addColorStop(0, a); g.addColorStop(1, b); o.fillStyle = g; }
    else { const g = o.createRadialGradient(SIZE / 2, SIZE * 0.42, SIZE * 0.05, SIZE / 2, SIZE / 2, SIZE * 0.78); g.addColorStop(0, a); g.addColorStop(1, b); o.fillStyle = g; }
    o.fillRect(0, 0, SIZE, SIZE);
  }

  // Objet : 74 % de la largeur ou 70 % de la hauteur au plus, posé un peu sous le centre.
  const scale = Math.min((SIZE * 0.74) / box.w, (SIZE * 0.7) / box.h);
  const w = box.w * scale, h = box.h * scale;
  const x = (SIZE - w) / 2, y = SIZE * 0.86 - h;

  if (shadow !== "none") {
    // Ombre de contact (ellipse sous l'objet)
    const strong = shadow === "strong";
    o.save();
    o.translate(SIZE / 2, y + h - h * 0.01);
    o.scale(1, 0.12);
    const r = w * (strong ? 0.5 : 0.46);
    const g = o.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(60,45,30,${strong ? 0.5 : 0.32})`);
    g.addColorStop(0.6, `rgba(60,45,30,${strong ? 0.18 : 0.1})`);
    g.addColorStop(1, "rgba(60,45,30,0)");
    o.fillStyle = g;
    o.beginPath(); o.arc(0, 0, r, 0, Math.PI * 2); o.fill();
    o.restore();
    // Ombre portée douce qui suit la forme
    o.shadowColor = `rgba(60,45,30,${strong ? 0.3 : 0.18})`;
    o.shadowBlur = strong ? 60 : 40;
    o.shadowOffsetY = strong ? 28 : 18;
  }
  o.drawImage(cutCanvas, box.x, box.y, box.w, box.h, x, y, w, h);

  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("Export impossible"))), bg ? "image/jpeg" : "image/png", 0.92));
}
