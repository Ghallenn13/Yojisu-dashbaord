// Étiquettes boutique : même format et mêmes règles de prix que etiquettes.py.
import type Anthropic from "@anthropic-ai/sdk";
import { claude, extractJson } from "./claude";
import { env } from "./env";
import { readInvoiceLines, type InvoiceLine } from "./connectors/google";
import { kvSet } from "./store";

export type LabelType = "alcool" | "epicerie" | "vaisselle";
export type Label = {
  nom: string; sous1: string; sous2: string; marque: string;
  contenance: number | null; unite: "L" | "KG";
  ht: number; type: LabelType; tva: number; prix: number;
  boutique: boolean; source: string;
};
export type LabelDraft = { title: string; createdAt: string; labels: Label[] };

const r1 = (x: number) => Math.round(x * 10) / 10;
export const defaultTva = (t: LabelType) => (t === "epicerie" ? 5.5 : 20);
/** Alcool : HT × 1,7 ; le reste : HT × 2,3 ; + TVA ; arrondi au dixième. */
export const salePrice = (l: Pick<Label, "ht" | "type" | "tva">) => r1(l.ht * (l.type === "alcool" ? 1.7 : 2.3) * (1 + l.tva / 100));

const STYLE = `Format de chaque étiquette (comme les étiquettes existantes de la boutique) :
- nom : court, en MAJUSCULES. Alcool : le nom du saké/whisky/umeshu (ex. "KUBOTA", "KANJUKU"). Épicerie : le type de produit (ex. "MISO ROUGE", "SAUCE SOJA", "PANKO").
- sous1 : précision courte (ex. "Junmai Daiginjo", "Umeshu", "Aka miso", "Chapelure japonaise", "Riz japonais · 2 kg").
- sous2 : alcool = degré au format "15,00%" ; épicerie = 2e précision courte ou "" (ex. "Doux", "20 sachets").
- marque : épicerie uniquement, en majuscules (ex. "KIKKOMAN") ; "" pour l'alcool.
- contenance : quantité d'UNE unité vendue, en litres ou kilos (0,72 pour 72 cl, 0,5 pour 500 g), null si inconnue ; unite : "L" ou "KG".
- type : "alcool", "epicerie" ou "vaisselle".
- boutique : false pour ce qui n'est pas vendu en boutique : formats restaurant (sauces et condiments ≥ 1 kg ou ≥ 1 L, riz et farines ≥ 5 kg, bidons, sachets portion), produits de cuisine (saké de cuisine…), frais, surgelés, consommables (baguettes jetables, emballages) ; sinon true.
Ne rien inventer : ce qui n'est pas sur la ligne reste "".`;

type Raw = Omit<Label, "prix" | "tva" | "ht" | "source"> & { pack?: number; ht?: number; tva?: number };

function finish(raw: Raw[], source: (i: number) => string, price: (r: Raw, i: number) => number): Label[] {
  return raw.map((r, i) => {
    const type: LabelType = r.type === "alcool" || r.type === "vaisselle" ? r.type : "epicerie";
    const tva = typeof r.tva === "number" ? r.tva : defaultTva(type);
    const ht = Math.round(price(r, i) * 10000) / 10000;
    const l = {
      nom: String(r.nom ?? "").toUpperCase(), sous1: r.sous1 ?? "", sous2: r.sous2 ?? "", marque: (r.marque ?? "").toUpperCase(),
      contenance: typeof r.contenance === "number" ? r.contenance : null, unite: r.unite === "KG" ? "KG" : "L",
      ht, type, tva, boutique: r.boutique !== false, source: source(i),
    } as Omit<Label, "prix">;
    return { ...l, prix: salePrice(l) } as Label;
  });
}

async function ask(content: Anthropic.ContentBlockParam[]): Promise<Raw[]> {
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: 8000,
    system: "Tu prépares les étiquettes de la boutique Yojis'u (épicerie, alcools et vaisselle japonais) à partir des achats fournisseurs. Réponds uniquement en JSON.",
    messages: [{ role: "user", content }],
  });
  return extractJson<Raw[]>(res.content.map((c) => (c.type === "text" ? c.text : "")).join(""));
}

// ---------- depuis les factures déjà traitées (feuille « Historique prix fournisseurs ») ----------

export type InvoiceRef = { supplier: string; number: string; date: string; count: number };

export async function listInvoices(): Promise<InvoiceRef[]> {
  const map = new Map<string, InvoiceRef>();
  for (const l of await readInvoiceLines()) {
    if (!l.invoice) continue;
    const k = `${l.supplier}|${l.invoice}`;
    const cur = map.get(k);
    if (cur) cur.count++; else map.set(k, { supplier: l.supplier, number: l.invoice, date: l.date, count: 1 });
  }
  return [...map.values()].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Trouve une facture : numéro exact, sinon la plus récente du fournisseur. */
export async function findInvoice(supplier?: string, number?: string): Promise<{ ref: InvoiceRef; lines: InvoiceLine[] } | null> {
  const all = await readInvoiceLines();
  const refs = await listInvoices();
  const s = norm(supplier ?? "");
  const ref = number
    ? refs.find((r) => norm(r.number) === norm(number) && (!s || norm(r.supplier).includes(s) || s.includes(norm(r.supplier))))
    : refs.find((r) => !s || norm(r.supplier).includes(s) || s.includes(norm(r.supplier)));
  if (!ref) return null;
  return { ref, lines: all.filter((l) => l.supplier === ref.supplier && l.invoice === ref.number) };
}

export async function labelsFromInvoice(supplier?: string, number?: string): Promise<LabelDraft> {
  const found = await findInvoice(supplier, number);
  if (!found) throw new Error(supplier ? `Aucune facture ${supplier} trouvée dans l'historique des prix.` : "Aucune facture trouvée.");
  const { ref, lines } = found;
  const listing = lines.map((l, i) => `${i}. ${l.label || l.product} | produit : ${l.product} | prix HT : ${l.unitPrice} € par ${l.unit || "unité"}`).join("\n");
  const raw = await ask([{
    type: "text",
    text: `Facture ${ref.supplier} n° ${ref.number} du ${ref.date}. Le prix HT est celui du conditionnement facturé (souvent un colis).
${listing}

${STYLE}
- pack : nombre d'unités vendues en boutique dans le conditionnement facturé (ex. "24/330ML" → 24, "12/300ml" → 12, "1/18L" → 1, "20 sachets" dans un seul paquet → 1).

Réponds avec un tableau JSON dans le même ordre, une entrée par ligne : [{"i":0,"nom":"","sous1":"","sous2":"","marque":"","contenance":0.33,"unite":"L","type":"alcool","pack":24,"boutique":true}]`,
  }]);
  const byI = new Map(raw.map((r, k) => [typeof (r as Raw & { i?: number }).i === "number" ? (r as Raw & { i: number }).i : k, r]));
  const ordered = lines.map((_, i) => byI.get(i) ?? ({ nom: lines[i].product, sous1: "", sous2: "", marque: "", contenance: null, unite: "L", type: "epicerie", boutique: false } as Raw));
  const labels = finish(ordered, (i) => `${ref.supplier} ${ref.number} · ${lines[i].label || lines[i].product}`, (r, i) => lines[i].unitPrice / Math.max(1, Number(r.pack) || 1));
  const draft = { title: `${ref.supplier} · facture ${ref.number} du ${ref.date.split("-").reverse().join("/")}`, createdAt: new Date().toISOString(), labels };
  await kvSet("labels:draft", draft);
  return draft;
}

// ---------- depuis un fichier (PDF ou photo) ----------

export async function labelsFromFile(file: File): Promise<LabelDraft> {
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const media: Anthropic.ContentBlockParam = isPdf
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
    : { type: "image", source: { type: "base64", media_type: (file.type || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp", data } };
  const raw = await ask([media, {
    type: "text",
    text: `Recopie chaque article de cette facture, sans rien inventer.
${STYLE}
- ht : prix HT d'UNE unité vendue en boutique (divise le prix du colis par le nombre d'unités).

Réponds avec un tableau JSON : [{"nom":"","sous1":"","sous2":"","marque":"","contenance":0.72,"unite":"L","type":"alcool","ht":19.0,"boutique":true}]`,
  }]);
  const labels = finish(raw, () => file.name, (r) => Number(r.ht) || 0);
  const draft = { title: `Facture ${file.name}`, createdAt: new Date().toISOString(), labels };
  await kvSet("labels:draft", draft);
  return draft;
}

// ---------- bibliothèque des étiquettes déjà faites ----------
export type LibraryLabel = Label & { savedAt: string };
const normTxt = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9.,%]+/g, " ").trim();
export const labelKey = (l: Pick<Label, "nom" | "sous1" | "sous2" | "marque" | "contenance">) => normTxt(`${l.nom}|${l.sous1}|${l.sous2}|${l.marque}|${l.contenance ?? ""}`);

/** Ajoute (ou met à jour) les étiquettes téléchargées dans la bibliothèque, et garde la trace du tirage. */
export async function rememberLabels(draft: LabelDraft): Promise<void> {
  const { kvGet } = await import("./store");
  const lib = await kvGet<Record<string, LibraryLabel>>("labels:library", {});
  const now = new Date().toISOString();
  const kept = draft.labels.filter((l) => l.boutique);
  for (const l of kept) lib[labelKey(l)] = { ...l, savedAt: now };
  await kvSet("labels:library", lib);
  const hist = await kvGet<Array<{ title: string; at: string; count: number; labels: Label[] }>>("labels:history", []);
  await kvSet("labels:history", [{ title: draft.title, at: now, count: kept.length, labels: kept }, ...hist].slice(0, 40));
}

const STOP = new Set(["en", "le", "la", "les", "de", "du", "des", "pour", "l", "d", "un", "une", "et", "etiquette", "etiquettes", "fais", "moi"]);
/** Cherche dans la bibliothèque : « curry en bloc moyen hanabi » → meilleures correspondances. */
export async function searchLabels(query: string, limit = 8): Promise<Array<LibraryLabel & { score: number }>> {
  const { kvGet } = await import("./store");
  const lib = Object.values(await kvGet<Record<string, LibraryLabel>>("labels:library", {}));
  const words = normTxt(query).split(" ").filter((w) => w && !STOP.has(w));
  if (!words.length) return lib.sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(0, limit).map((l) => ({ ...l, score: 0 }));
  return lib
    .map((l) => {
      const hay = normTxt(`${l.nom} ${l.sous1} ${l.sous2} ${l.marque} ${l.contenance ?? ""}${l.contenance ? l.unite : ""}`);
      const toks = new Set(hay.split(" "));
      const score = words.reduce((s, w) => s + (toks.has(w) ? 1 : hay.includes(w) ? 0.6 : 0), 0) / words.length;
      return { ...l, score };
    })
    .filter((l) => l.score >= 0.5)
    .sort((a, b) => b.score - a.score || b.savedAt.localeCompare(a.savedAt))
    .slice(0, limit);
}
