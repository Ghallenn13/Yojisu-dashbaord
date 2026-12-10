// Google Drive & Sheets via le petit script Google installé sur ton compte
// (google-apps-script/hub-bridge.gs). Côté serveur uniquement.
import { env } from "../env";

async function bridge<T>(payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(env.driveBridgeUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, secret: env.driveBridgeSecret }),
    redirect: "follow",
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Script Google : erreur ${res.status}`);
  const data = (await res.json()) as T & { error?: string };
  if (data.error) throw new Error(`Script Google : ${data.error}`);
  return data;
}

/** Dépose un fichier dans le dossier « A traiter » : tes scripts prennent le relais. */
export async function uploadToInbox(name: string, mimeType: string, bytes: Buffer): Promise<{ id: string; link?: string }> {
  return bridge({ action: "upload", name, mimeType, data: bytes.toString("base64") });
}

export type InvoiceLine = { date: string; supplier: string; product: string; unit: string; qty: number; unitPrice: number; source: string };

/**
 * Lit l'onglet « Lignes » de la feuille des factures.
 * Colonnes : date | fournisseur | produit | unité | quantité | prix unitaire HT | source
 */
export async function readInvoiceLines(): Promise<InvoiceLine[]> {
  const { rows } = await bridge<{ rows: unknown[][] }>({ action: "lines" });
  const n = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(",", ".").replace(/[^\d.-]/g, "")) || 0);
  return rows
    .filter((r) => r[1] && r[2])
    .map((r) => ({
      date: String(r[0] ?? ""),
      supplier: String(r[1]).trim(),
      product: String(r[2]).trim(),
      unit: String(r[3] ?? ""),
      qty: n(r[4]),
      unitPrice: n(r[5]),
      source: String(r[6] || "facture Drive"),
    }));
}
