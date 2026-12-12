// Registre des modules (onglets). Ajouter un module = ajouter une entrée ici.
import type { Block } from "./blocks";

export type ModuleDef = {
  id: string;
  label: string;
  group: "pilotage" | "outils" | "systeme";
  /** Ce dont parle cette page : aide le chat à reconnaître quand changer d'onglet. */
  topics: string;
  defaultBlocks: Block[];
};

const b = (id: string, type: Block["type"], title: string, x: number, y: number, w: number, h: number, extra: Partial<Block> = {}): Block => ({
  id, type, title, layout: { x, y, w, h }, ...extra,
});

export const MODULES: ModuleDef[] = [
  {
    id: "accueil", label: "Accueil", group: "pilotage",
    topics: "vue d'ensemble de la journée, chiffres du jour, alertes",
    defaultBlocks: [
      b("k1", "kpi", "CA du jour", 0, 0, 3, 2, { source: "sales.today.ca" }),
      b("k2", "kpi", "Couverts", 3, 0, 3, 2, { source: "sales.today.covers" }),
      b("k3", "kpi", "Ticket moyen", 6, 0, 3, 2, { source: "sales.today.avg" }),
      b("k5", "kpi", "CA du mois", 9, 0, 3, 2, { source: "sales.month.ca" }),
      b("c1", "chart", "CA 7 jours · N et N-1", 0, 2, 8, 5, { source: "sales.daily7", chart: "bars" }),
      b("k4", "list", "Prévision de fréquentation", 8, 2, 4, 6, { source: "forecast.week" }),
      b("l1", "list", "Prochaines échéances", 8, 8, 4, 4, { source: "contracts.upcoming" }),
      b("l2", "list", "Top ventes du mois", 0, 7, 8, 5, { source: "sales.top?scope=month" }),
      b("l3", "list", "Notes du calendrier", 0, 12, 6, 5, { source: "calendar.next" }),
    ],
  },
  {
    id: "ventes", label: "Ventes & affluence", group: "pilotage",
    topics: "chiffre d'affaires, couverts, ticket moyen, affluence, plats vendus, comparaison N-1, prévisions",
    defaultBlocks: [
      b("k1", "kpi", "CA du mois", 0, 0, 3, 2, { source: "sales.month.ca" }),
      b("k2", "kpi", "Couverts du mois", 3, 0, 3, 2, { source: "sales.month.covers" }),
      b("k3", "kpi", "Ticket moyen du mois", 6, 0, 3, 2, { source: "sales.month.avg" }),
      b("k4", "kpi", "CA emporter du mois", 9, 0, 3, 2, { source: "sales.month.emporter.ca" }),
      b("c1", "chart", "CA par jour · 30 jours, N et N-1", 0, 2, 8, 5, { source: "sales.daily30", chart: "line" }),
      b("f1", "list", "Prévision de fréquentation · 7 jours", 8, 2, 4, 6, { source: "forecast.week" }),
      b("h1", "list", "Affluence moyenne · jour × heure (8 semaines)", 0, 7, 8, 6, { source: "sales.heatmap?weeks=8&m=covers" }),
      b("f2", "list", "Prévu contre réel · 14 jours", 8, 8, 4, 5, { source: "forecast.accuracy" }),
      b("c2", "chart", "Sur place et à emporter · 12 semaines", 0, 13, 6, 5, { source: "sales.modes.weekly?weeks=12", chart: "line" }),
      b("c3", "chart", "Affluence par heure · jour affiché", 6, 13, 6, 5, { source: "sales.hourly", chart: "bars" }),
      b("l2", "list", "Top plats & boissons (30 j)", 0, 18, 6, 5, { source: "sales.top30" }),
      b("x1", "accounting", "Export comptable", 6, 18, 6, 4),
    ],
  },
  {
    id: "achats", label: "Achats & marges", group: "pilotage",
    topics: "factures, bons de livraison, fournisseurs, prix d'achat, hausses de prix, Metro, Promocash, comparaison fournisseurs",
    defaultBlocks: [
      b("d1", "invoice-drop", "Factures & bons de livraison", 0, 0, 12, 4),
      b("c1", "chart", "Dépenses par fournisseur (3 mois)", 0, 4, 6, 5, { source: "purchases.bySupplier", chart: "donut" }),
      b("l1", "list", "Hausses de prix récentes", 6, 4, 6, 5, { source: "purchases.priceChanges" }),
      b("s1", "supplier-compare", "Comparer mes fournisseurs", 0, 9, 12, 7),
    ],
  },
  {
    id: "stocks", label: "Stocks & inventaire", group: "pilotage",
    topics: "stock, inventaire, quantités en réserve, produits par fournisseur, valeur du stock",
    defaultBlocks: [b("i1", "inventory", "Inventaire par fournisseur", 0, 0, 12, 12)],
  },
  {
    id: "contrats", label: "Contrats & alertes", group: "pilotage",
    topics: "contrats, engagements, résiliation, échéances, préavis, abonnements, JDC, Lightspeed, PayGreen",
    defaultBlocks: [b("t1", "contracts", "Contrats", 0, 0, 12, 9)],
  },
  {
    id: "calendrier", label: "Calendrier", group: "pilotage",
    topics: "dates, rendez-vous, notes partagées, vacances, jours fériés, événements, rappels",
    defaultBlocks: [b("a1", "calendar", "Calendrier partagé", 0, 0, 12, 15)],
  },
  {
    id: "tickets", label: "Tickets clients", group: "outils",
    topics: "retrouver le ticket d'un client, duplicata, facture, note de frais, ticket détaillé ou sans détail, à partir de la date et du montant",
    defaultBlocks: [b("t1", "tickets", "Retrouver un ticket client", 0, 0, 12, 10)],
  },
  {
    id: "chef", label: "Chef IA", group: "outils",
    topics: "créer une recette, un plat, un cocktail, un dessert, idées de plat du jour",
    defaultBlocks: [b("f1", "chef", "Chef IA", 0, 0, 12, 12)],
  },
  {
    id: "recettes", label: "Carnet de recettes", group: "outils",
    topics: "recettes enregistrées, fiches techniques, quantités, cocktails, thés",
    defaultBlocks: [b("r1", "recipes", "Carnet de recettes", 0, 0, 12, 12)],
  },
  {
    id: "boutique", label: "Boutique & étiquettes", group: "outils",
    topics: "arrivage boutique, étiquettes, fiches A6, prix de vente, import caisse",
    defaultBlocks: [b("e1", "labels", "Arrivage boutique", 0, 0, 12, 10)],
  },
  {
    id: "studio", label: "Studio photo", group: "outils",
    topics: "photos produits, vaisselle, détourage, fond, fiche produit pour le site, import depuis un lien fournisseur",
    defaultBlocks: [b("p1", "studio", "Studio photo", 0, 0, 12, 12)],
  },
  {
    id: "veille", label: "Veille", group: "outils",
    topics: "actualités, tendances, réglementation, concurrence, événements à Aix",
    defaultBlocks: [b("v1", "veille", "Veille du jour", 0, 0, 12, 10)],
  },
  {
    id: "parametres", label: "Paramètres", group: "systeme",
    topics: "utilisateurs, connexions, thème, installation de l'app",
    defaultBlocks: [b("x1", "settings", "Paramètres", 0, 0, 12, 10)],
  },
];

export function getModule(id: string): ModuleDef | undefined {
  return MODULES.find((m) => m.id === id);
}
