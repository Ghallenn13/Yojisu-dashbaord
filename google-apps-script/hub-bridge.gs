/**
 * Yojis'u Hub — pont Google Drive / Sheets
 * ----------------------------------------
 * Ce script tourne avec TON compte Google : il dépose les factures dans
 * « A traiter » et renvoie au hub les lignes de factures (prix).
 *
 * Installation : voir le README du dépôt (étape 2).
 */

// 1. Colle ici une longue phrase secrète (la même que DRIVE_BRIDGE_SECRET dans Vercel).
const SECRET = 'COLLE_ICI_TON_SECRET';

// 2. ID du dossier « A traiter » (dans son URL, après /folders/).
const INBOX_FOLDER_ID = 'COLLE_ICI_L_ID_DU_DOSSIER';

// 3. ID de la feuille des factures (dans son URL, entre /d/ et /edit).
//    Elle doit contenir un onglet « Lignes » :
//    date | fournisseur | produit | unité | quantité | prix unitaire HT | source
const SHEET_ID = 'COLLE_ICI_L_ID_DE_LA_FEUILLE';

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json({ error: 'requête illisible' });
  }
  if (body.secret !== SECRET) return json({ error: 'accès refusé' });

  if (body.action === 'ping') return json({ ok: true });

  if (body.action === 'upload') {
    const blob = Utilities.newBlob(Utilities.base64Decode(body.data), body.mimeType, body.name);
    const file = DriveApp.getFolderById(INBOX_FOLDER_ID).createFile(blob);
    return json({ id: file.getId(), link: file.getUrl() });
  }

  if (body.action === 'lines') {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Lignes');
    if (!sheet) return json({ rows: [] });
    const rows = sheet.getDataRange().getValues().slice(1).map(function (r) {
      return r.map(function (v) {
        return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd') : v;
      });
    });
    return json({ rows: rows });
  }

  return json({ error: 'action inconnue' });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
