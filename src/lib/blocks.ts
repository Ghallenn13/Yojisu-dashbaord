// Définition des blocs. Chaque page du hub est une grille de blocs.
// Un bloc = un type d'affichage + une source de données + une position.

export type ChartKind = "bars" | "line" | "area" | "donut";

export type BlockType =
  | "kpi" // un chiffre clé
  | "chart" // graphique (barres, courbe, aire, anneau)
  | "list" // liste (top plats, alertes…)
  | "note" // texte libre
  | "shortcut" // raccourci vers une page ou une action
  // Blocs « outils » propres à un module :
  | "inventory"
  | "calendar"
  | "studio"
  | "invoice-drop"
  | "supplier-compare"
  | "contracts"
  | "recipes"
  | "fiches" // fiches techniques
  | "incidents" // incidents (pas de gaz, rupture…)
  | "journal" // journal de bord
  | "menu-eng" // ingénierie de la carte
  | "simulator" // simulateur « et si… »
  | "pairs" // plats associés
  | "experiments" // carnet d'expériences
  | "labels"
  | "settings"
  | "accounting" // export comptable mensuel
  | "tickets"; // duplicata de tickets clients

export type Block = {
  id: string;
  type: BlockType;
  title: string;
  source?: string; // clé d'une source de données (voir lib/data/sources.ts)
  chart?: ChartKind;
  text?: string;
  href?: string;
  hideOnMobile?: boolean;
  mobile?: { order?: number; hidden?: boolean }; // disposition propre au téléphone (ordre, masqué)
  visibleTo?: Array<"admin" | "direction" | "comptable">;
  createdBy?: "user" | "chat";
  period?: 1 | 7 | 30; // période fixe en jours pour les sources qui l'acceptent
  periodPicker?: boolean; // sélecteur 1 j / 7 j / 30 j affiché seulement si demandé
  sortBy?: "ca" | "qty"; // tri des tops de ventes
  layout: { x: number; y: number; w: number; h: number };
};

export const TOOL_BLOCKS: BlockType[] = [
  "inventory", "calendar", "studio", "invoice-drop", "supplier-compare", "contracts", "recipes", "fiches", "incidents", "journal", "menu-eng", "simulator", "pairs", "experiments", "labels", "settings", "accounting", "tickets",
];

/** Sources dont la période se règle sur le bloc (sélecteur 1 j / 7 j / 30 j). */
export const supportsPeriod = (source?: string) => !!source && /^sales\.(top|categories)/.test(source);
/** Tops de ventes : triables par CA ou par quantité. */
export const supportsSort = (source?: string) => !!source && /^sales\.top/.test(source);
export const PERIODS: Array<[1 | 7 | 30, string]> = [[1, "1 j"], [7, "7 j"], [30, "30 j"]];

export function newBlockId(): string {
  return "b_" + Math.random().toString(36).slice(2, 9);
}

/** Place un nouveau bloc sous les autres. */
export function placeBelow(blocks: Block[], w: number, h: number): Block["layout"] {
  const bottom = blocks.reduce((m, b) => Math.max(m, b.layout.y + b.layout.h), 0);
  return { x: 0, y: bottom, w, h };
}
