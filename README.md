# Yojis'u Hub

Tableau de bord interne de Yojis'u : pilotage (ventes, achats, stocks, contrats, calendrier),
création (Chef IA, carnet de recettes), boutique (étiquettes, studio photo) et veille.
Chaque page est une grille de blocs que l'on déplace, redimensionne, ajoute ou supprime,
à la main ou en le demandant au chat. L'app s'installe sur ordinateur et téléphone.

Tout ce qui utilise Claude passe par **ta clé API** (crédits de la Console), jamais par ton abonnement.

---

## Mise en ligne (une seule fois, environ 30 minutes)

### 1. Supabase (base de données, gratuit)
1. Crée un compte sur supabase.com, puis **New project** (région : Paris / eu-west-3).
2. **SQL Editor › New query** : colle le contenu de `supabase/schema.sql`, puis **Run**.
3. **Project Settings › API** : note l'**URL** et la clé **service_role** (secrète).

### 2. Google (dépôt des factures + lecture des prix)
Le hub passe par un petit script Google qui tourne avec le compte du resto (admin@yojisu.com).
1. script.google.com › **Nouveau projet** « Yojis'u Hub », puis colle le contenu de `google-apps-script/hub-bridge.gs`.
2. Remplis en haut du script : `SECRET` (phrase secrète), l'ID du dossier « À traiter », l'ID de la feuille
   « Historique prix fournisseurs » et l'ID de l'« Échéancier ».
3. **Déployer › Nouveau déploiement › Application Web** : exécuter en tant que **Moi**, accès **Tout le monde**
   (le script refuse toute requête sans la phrase secrète). Autorise, puis copie l'URL qui finit par `/exec`.

Le hub lit ainsi directement ce que tes scripts tiennent déjà à jour :
- les prix unitaires (onglet *Historique*) → inventaire, comparaison des fournisseurs, hausses de prix ;
- les montants des factures (onglets mensuels de l'échéancier) → dépenses par fournisseur.

### 3. Vercel (hébergement, gratuit)
1. Crée un compte sur vercel.com avec ton compte GitHub.
2. **Add New › Project** : choisis le dépôt `yojisu-hub`, puis **Deploy**.
3. **Settings › Environment Variables** : ajoute chaque variable de `.env.example` avec tes vraies valeurs
   (clé Claude, clé Zelty, Supabase, URL et phrase secrète du script Google, mots de passe).
4. **Deployments › Redeploy**. L'adresse de ton hub s'affiche (ex. `yojisu-hub.vercel.app`).

### 4. Installer l'app
- **Windows / Mac / Android** : ouvre l'adresse dans Chrome ou Edge, puis Paramètres › « Installer sur cet appareil ».
- **iPhone** : Safari › bouton Partager › « Sur l'écran d'accueil ».

---

## Ce qui marche dans cette version
- Connexion par identifiant et mot de passe, rôles admin / direction / comptable.
- Toutes les pages en blocs : déplacer, redimensionner, ajouter, supprimer, annuler. Disposition propre à chaque utilisateur.
- Graphiques en barres, courbe, aire ou anneau, au choix sur chaque bloc.
- Chat contextuel en bas : il sait sur quelle page tu es, change d'onglet tout seul si tu parles d'autre chose,
  crée et modifie des blocs, ajoute des notes au calendrier, crée des fonds et retouches pour le Studio.
- Ventes Zelty (CA, couverts, ticket moyen, affluence, top ventes), météo.
- Achats : dépôt de factures/BL vers « A traiter » (tes scripts prennent le relais), comparaison de fournisseurs, hausses de prix.
- Stocks : inventaire par fournisseur (sélection multiple), tableau modifiable, export Excel, historique.
- Contrats avec échéances, calendrier partagé avec notes et visibilité.
- Chef IA (3 propositions, mise en test, notes qui affinent les suivantes), carnet de recettes avec multiplicateur.
- Boutique : lecture de la facture d'arrivage et calcul des prix (×2,3, alcools ×1,7, TVA, arrondi au dixième).
- Studio : import des photos et du texte depuis un lien fournisseur, réécriture de la fiche produit.
- Veille : résumé du jour par recherche web.

## Prochaines étapes prévues
- Traitement des photos du Studio (détourage, fond beige dégradé, ombres) avec le même rendu que les photos CNB.
- Génération des étiquettes, fiches A6 et import Zelty à partir de ton modèle existant (`etiquettes.py`).
- Veille automatique chaque matin et notifications push des alertes.
- Vérifier les noms de champs exacts de l'API Zelty avec la vraie clé (`src/lib/connectors/zelty.ts`).

## Pour développer
```bash
npm install
cp .env.example .env.local   # puis remplis les valeurs
npm run dev                   # http://localhost:3000
```
Sans Supabase, les données sont gardées dans `.data/store.json` (local uniquement).

### Ajouter un module
1. Ajoute une entrée dans `src/lib/modules.ts` (id, nom, sujets, blocs par défaut).
2. Si le module a un outil propre, crée son composant dans `src/components/modules/` et ajoute-le dans `src/components/blocks/ToolBlock.tsx`.
Le menu, le chat et la disposition en blocs le prennent en compte automatiquement.
