// Google Drive & Sheets via un compte de service. Côté serveur uniquement.
import { google } from "googleapis";
import { Readable } from "stream";
import { env } from "../env";

function auth() {
  const creds = JSON.parse(env.googleServiceAccount);
  return new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ["https://www.googleapis.com/auth/drive", "https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
}

/** Dépose un fichier dans le dossier « A traiter » : tes scripts prennent le relais. */
export async function uploadToInbox(name: string, mimeType: string, bytes: Buffer): Promise<{ id: string; link?: string }> {
  const drive = google.drive({ version: "v3", auth: auth() });
  const res = await drive.files.create({
    requestBody: { name, parents: [env.driveInboxFolderId] },
    media: { mimeType, body: Readable.from(bytes) },
    fields: "id,webViewLink",
    supportsAllDrives: true,
  });
  return { id: res.data.id ?? "", link: res.data.webViewLink ?? undefined };
}

export type InvoiceLine = { date: string; supplier: string; product: string; unit: string; qty: number; unitPrice: number; source: string };

/**
 * Lit l'onglet « Lignes » de la feuille des factures.
 * Colonnes attendues : date | fournisseur | produit | unité | quantité | prix unitaire HT | source
 */
export async function readInvoiceLines(): Promise<InvoiceLine[]> {
  const sheets = google.sheets({ version: "v4", auth: auth() });
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: env.invoicesSheetId, range: "Lignes!A2:G" });
  const n = (v: unknown) => Number(String(v ?? "").replace(",", ".").replace(/[^\d.-]/g, "")) || 0;
  return (res.data.values ?? [])
    .filter((r) => r[1] && r[2])
    .map((r) => ({
      date: String(r[0] ?? ""),
      supplier: String(r[1]).trim(),
      product: String(r[2]).trim(),
      unit: String(r[3] ?? ""),
      qty: n(r[4]),
      unitPrice: n(r[5]),
      source: String(r[6] ?? "facture Drive"),
    }));
}
