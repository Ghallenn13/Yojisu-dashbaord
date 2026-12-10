/**
 * Yojis'u Hub — pont Google Drive / Sheets
 * ----------------------------------------
 * Ce script tourne avec le compte Google du resto : il dépose les factures
 * dans « À traiter » et renvoie au hub les prix et les montants de factures
 * déjà relevés par tes scripts.
 *
 * Installation : voir le README du dépôt (étape 2).
 */

// Phrase secrète (la même que DRIVE_BRIDGE_SECRET dans Vercel).
const SECRET = 'COLLE_ICI_TON_SECRET';

// Dossier Drive « À traiter » (ID dans son URL, après /folders/).
const INBOX_FOLDER_ID = 'COLLE_ICI_L_ID_DU_DOSSIER';

// Feuille « Historique prix fournisseurs » — onglet Historique :
// Date facture | Fournisseur | Produit | Libellé facture | Unité | Prix unitaire HT | N° facture
const PRICES_SHEET_ID = 'COLLE_ICI_L_ID_HISTORIQUE_PRIX';

// Feuille « Échéancier » — un onglet par mois :
// Fournisseur | N° facture | Date facture | Montant TTC | …
const ECHEANCIER_SHEET_ID = 'COLLE_ICI_L_ID_ECHEANCIER';
const ECHEANCIER_SKIP = ['⚠️ À traiter', 'Suivi traitement', 'Actions Drive'];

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

  if (body.action === 'prices') {
    const sheet = SpreadsheetApp.openById(PRICES_SHEET_ID).getSheetByName('Historique');
    if (!sheet) return json({ rows: [] });
    return json({ rows: clean(sheet.getDataRange().getValues().slice(1)) });
  }

  if (body.action === 'invoices') {
    const rows = [];
    SpreadsheetApp.openById(ECHEANCIER_SHEET_ID).getSheets().forEach(function (sh) {
      if (ECHEANCIER_SKIP.indexOf(sh.getName()) >= 0) return;
      clean(sh.getDataRange().getValues().slice(1)).forEach(function (r) {
        if (r[0] && r[3] !== '') rows.push([r[0], r[1], r[2], r[3]]);
      });
    });
    return json({ rows: rows });
  }

  return json({ error: 'action inconnue' });
}

function clean(rows) {
  return rows.map(function (r) {
    return r.map(function (v) {
      return v instanceof Date ? Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd') : v;
    });
  });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
