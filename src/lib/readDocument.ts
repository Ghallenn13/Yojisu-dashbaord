// Lecture d'un document déposé (PDF ou photo) par Claude : contrat ou facture fournisseur.
import type Anthropic from "@anthropic-ai/sdk";
import { claude, extractJson } from "./claude";
import { env } from "./env";

async function readFile(file: File, instruction: string, maxTokens = 4000): Promise<string> {
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const media: Anthropic.ContentBlockParam = isPdf
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
    : { type: "image", source: { type: "base64", media_type: (file.type || "image/jpeg") as "image/jpeg" | "image/png" | "image/webp", data } };
  const res = await claude().messages.create({
    model: env.anthropicModel,
    max_tokens: maxTokens,
    system: "Tu lis des documents pour le restaurant Yojis'u. Tu recopies ce qui est écrit, sans rien inventer, et tu réponds uniquement en JSON.",
    messages: [{ role: "user", content: [media, { type: "text", text: instruction }] }],
  });
  return res.content.map((c) => (c.type === "text" ? c.text : "")).join("");
}

export type ContractDraft = { name: string; end: string; notice: string; amount: string; status: string; notes: string };

export async function readContract(file: File): Promise<ContractDraft> {
  const today = new Date().toISOString().slice(0, 10);
  const text = await readFile(file, `Lis ce contrat (aujourd'hui : ${today}) et réponds avec :
{"name":"Prestataire · objet (ex. JDC · location TPE)","end":"AAAA-MM-JJ ou vide","notice":"préavis (ex. 3 mois) ou vide","amount":"montant et périodicité (ex. 85,56 € TTC/mois) ou vide","notes":"2 à 4 phrases utiles : début, durée, tacite reconduction, comment résilier (lettre recommandée, adresse…), frais ou pénalités de sortie, numéro de contrat"}
- end : date de fin de l'engagement en cours. Si le contrat se renouvelle tout seul, calcule la prochaine échéance à partir de la date de début et de la durée. Vide si impossible à savoir.
- Ce qui n'est pas écrit reste vide.`, 1500);
  const d = extractJson<Partial<ContractDraft>>(text);
  return { name: d.name ?? file.name, end: /^\d{4}-\d{2}-\d{2}$/.test(d.end ?? "") ? d.end! : "", notice: d.notice ?? "", amount: d.amount ?? "", status: "actif", notes: d.notes ?? "" };
}

export type InvoiceLinesDraft = { supplier: string; date: string; number: string; lines: Array<{ product: string; unit: string; unitPrice: number; qty: number }> };

export async function readInvoice(file: File): Promise<InvoiceLinesDraft> {
  const text = await readFile(file, `Lis cette facture ou ce bon de livraison fournisseur et réponds avec :
{"supplier":"nom court du fournisseur","date":"AAAA-MM-JJ","number":"numéro de facture","lines":[{"product":"nom clair du produit, avec son conditionnement (ex. Glace vanille bac 2,5 L)","unit":"unité facturée (colis, kg, pièce, bac…)","unitPrice":12.5,"qty":2}]}
- unitPrice : prix unitaire HORS TAXES de l'unité facturée, après remise s'il y en a une.
- Une entrée par article ; ignore les frais de port, consignes et lignes de total.`, 6000);
  const d = extractJson<InvoiceLinesDraft>(text);
  return {
    supplier: d.supplier ?? "", date: d.date ?? "", number: d.number ?? "",
    lines: (d.lines ?? []).filter((l) => l.product).map((l) => ({ product: String(l.product), unit: String(l.unit ?? ""), unitPrice: Number(l.unitPrice) || 0, qty: Number(l.qty) || 0 })),
  };
}
