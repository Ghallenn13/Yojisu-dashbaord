// Google Drive & Sheets via le petit script Google installé sur le compte du resto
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

const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/\s/g, "").replace(",", ".").replace(/[^\d.-]/g, "")) || 0);

/** Accepte AAAA-MM-JJ ou JJ/MM/AAAA, renvoie AAAA-MM-JJ. */
export function isoDate(v: unknown): string {
  const s = String(v ?? "").trim();
  const fr = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (fr) return `${fr[3].length === 2 ? "20" + fr[3] : fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  return s.slice(0, 10);
}

/** Dépose un fichier dans le dossier « À traiter » : tes scripts prennent le relais. */
export async function uploadToInbox(name: string, mimeType: string, bytes: Buffer): Promise<{ id: string; link?: string }> {
  return bridge({ action: "upload", name, mimeType, data: bytes.toString("base64") });
}

export type InvoiceLine = { date: string; supplier: string; product: string; label: string; unit: string; unitPrice: number; invoice: string; source: string };

/** Historique des prix relevés par tes scripts (feuille « Historique prix fournisseurs »). */
export async function readInvoiceLines(): Promise<InvoiceLine[]> {
  const { rows } = await bridge<{ rows: unknown[][] }>({ action: "prices" });
  return rows
    .filter((r) => r[1] && r[2])
    .map((r) => ({
      date: isoDate(r[0]),
      supplier: String(r[1]).trim(),
      product: String(r[2]).trim(),
      label: String(r[3] ?? "").trim(),
      unit: String(r[4] ?? ""),
      invoice: String(r[6] ?? "").trim(),
      unitPrice: num(r[5]),
      source: r[6] ? `facture ${r[6]}` : "facture Drive",
    }));
}

export type InvoiceTotal = { supplier: string; number: string; date: string; amountTTC: number };

/** Montants des factures (échéancier, un onglet par mois). */
export async function readInvoiceTotals(): Promise<InvoiceTotal[]> {
  const { rows } = await bridge<{ rows: unknown[][] }>({ action: "invoices" });
  return rows.map((r) => ({ supplier: String(r[0]).trim(), number: String(r[1] ?? ""), date: isoDate(r[2]), amountTTC: num(r[3]) }));
}
