// Registre des modules (onglets). Ajouter un module = ajouter une entrée ici.
import type { Block } from "./blocks";

export type ModuleDef = {
  id: string;
  label: string;
  group: "pilotage" | "outils" | "labo" | "systeme";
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
    id: "previsions", label: "Prévisions", group: "pilotage",
    topics: "prévisions, demain, semaine prochaine, couverts prévus, CA prévu, articles à prévoir, heures de rush, fiabilité des prévisions",
    defaultBlocks: [
      b("p1", "list", "Demain : ce qui est prévu", 0, 0, 5, 7, { source: "forecast.metrics" }),
      b("p2", "list", "Fréquentation · 7 jours", 5, 0, 7, 7, { source: "forecast.week" }),
      b("p3", "chart", "CA prévu · 7 jours, avec N-1", 0, 7, 7, 5, { source: "forecast.ca7", chart: "bars" }),
      b("p4", "chart", "Heures de rush · prochain service", 7, 7, 5, 5, { source: "forecast.hours", chart: "bars" }),
      b("p5", "list", "Articles attendus · 7 jours", 0, 12, 7, 8, { source: "forecast.items?n=15" }),
      b("p6", "kpi", "CA du mois · projection", 7, 12, 5, 2, { source: "sales.month.ca" }),
      b("p7", "list", "Fiabilité des prévisions", 7, 14, 5, 6, { source: "forecast.reliability" }),
      b("p8", "list", "Prévu contre réel · couverts", 0, 20, 7, 5, { source: "forecast.accuracy" }),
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
      b("m1", "list", "Ratio matière des plats", 0, 16, 12, 6, { source: "fiches.ratios" }),
    ],
  },
  {
    id: "stocks", label: "Inventaire", group: "pilotage",
    topics: "inventaire, quantités en réserve, produits par fournisseur, valeur du stock, inventaires enregistrés",
    defaultBlocks: [b("i1", "inventory", "Inventaire par fournisseur", 0, 0, 12, 12)],
  },
  {
    id: "journal", label: "Journal de bord", group: "pilotage",
    topics: "journal de bord, ce qui s'est passé tel jour, historique des journées, météo passée, notes du jour",
    defaultBlocks: [b("j1", "journal", "Journal de bord", 0, 0, 12, 16)],
  },
  {
    id: "agenda", label: "Agenda", group: "pilotage",
    topics: "calendrier, notes partagées, rendez-vous, événements, rappels, incidents (panne, pas de gaz, rupture, coupure) et leur incidence, contrats, engagements, résiliation, échéances, préavis, abonnements, JDC, Lightspeed, PayGreen",
    defaultBlocks: [b("a1", "calendar", "Calendrier partagé", 0, 0, 12, 15), b("i1", "incidents", "Incidents", 0, 15, 12, 8), b("t1", "contracts", "Contrats", 0, 23, 12, 9)],
  },
  {
    id: "tickets", label: "Tickets clients", group: "outils",
    topics: "retrouver le ticket d'un client, duplicata, facture, note de frais, ticket détaillé ou sans détail, à partir de la date et du montant",
    defaultBlocks: [b("t1", "tickets", "Retrouver un ticket client", 0, 0, 12, 10)],
  },
  {
    id: "recettes", label: "Recettes & fiches", group: "outils",
    topics: "fiches techniques, coût matière, ratio matière, marge par plat, grammages, recettes enregistrées, sous-recettes, sauces, cocktails, thés",
    defaultBlocks: [b("f1", "fiches", "Fiches techniques", 0, 0, 12, 14), b("r1", "recipes", "Carnet de recettes", 0, 14, 12, 12)],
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
    id: "carte", label: "Ingénierie de la carte", group: "labo",
    topics: "ingénierie de la carte, menu engineering, stars, chevaux de trait, énigmes, poids morts, popularité et marge des plats",
    defaultBlocks: [b("e1", "menu-eng", "Ingénierie de la carte", 0, 0, 12, 18)],
  },
  {
    id: "simulateur", label: "Simulateur « et si… »", group: "labo",
    topics: "simulation, et si je change le prix, retirer un plat de la carte, effet sur le CA et la marge",
    defaultBlocks: [b("s1", "simulator", "Simulateur « et si… »", 0, 0, 12, 12)],
  },
  {
    id: "associes", label: "Plats associés", group: "labo",
    topics: "plats commandés ensemble, paniers, idées de formules, ventes croisées",
    defaultBlocks: [b("a1", "pairs", "Plats associés", 0, 0, 12, 18)],
  },
  {
    id: "experiences", label: "Carnet d'expériences", group: "labo",
    topics: "expériences, tester un changement de prix, nouveau plat, promotion, effet mesuré, verdict",
    defaultBlocks: [b("x1", "experiments", "Carnet d'expériences", 0, 0, 12, 16)],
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
