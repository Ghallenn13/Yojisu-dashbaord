// Fiches techniques : coût matière d'un plat à partir des grammages (saisis une fois)
// et des prix d'achat (repris des factures), ratio et marge face au prix de vente encaissé (Zelty).

export type QtyUnit = "g" | "kg" | "ml" | "L" | "pièce";
export type BaseUnit = "kg" | "L" | "pièce";
export type FicheLine = {
  name: string; // ingrédient tel qu'affiché
  qty: number; // quantité par portion
  unit: QtyUnit;
  // Prix : soit un produit de facture (fournisseur|produit) et la contenance de l'unité facturée,
  // soit un prix manuel par unité de base (sous-recette maison, produit sans facture).
  product?: string; // clé « fournisseur|produit » des factures
  packSize?: number; // contenance de l'unité facturée, en unité de base (sac 10 kg → 10)
  manualPrice?: number; // € HT par unité de base
  baseUnit: BaseUnit;
  note?: string; // « sous-recette », etc.
};
export type Fiche = {
  dish: string; // nom exact du plat dans Zelty
  portions: number; // le prix de vente est pour 1 portion ; les quantités pour `portions` portions
  lines: FicheLine[];
  takeawayCost: number; // contenant à emporter, € HT
  tvaIn: number; // TVA sur place, % (10 en général, 20 pour l'alcool)
  tvaOut: number; // TVA à emporter, %
  priceOverride?: number; // prix TTC de la carte, si l'on ne veut pas le prix moyen encaissé
  updatedAt: string;
  author?: string;
};
export type PriceRef = { price: number; date: string; prev?: number; prevDate?: string; unit: string; supplier: string };
export const TARGET_RATIO = 0.28; // objectif : coût matière ≤ 28 % du prix HT

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Quantité convertie dans l'unité de base de l'ingrédient (g → kg, ml → L). */
export function toBase(qty: number, unit: QtyUnit, base: BaseUnit): number {
  if (unit === "g" && base === "kg") return qty / 1000;
  if (unit === "ml" && base === "L") return qty / 1000;
  return qty;
}
/** Prix HT par unité de base d'une ligne, ou null s'il manque. */
export function unitCost(l: FicheLine, prices: Record<string, PriceRef>): number | null {
  if (l.product && prices[l.product]) return prices[l.product].price / (l.packSize && l.packSize > 0 ? l.packSize : 1);
  if (typeof l.manualPrice === "number" && l.manualPrice >= 0) return l.manualPrice;
  return null;
}
/** Coût d'une ligne pour 1 portion. */
export function lineCost(l: FicheLine, prices: Record<string, PriceRef>, portions = 1): number | null {
  const u = unitCost(l, prices);
  return u === null ? null : (toBase(l.qty, l.unit, l.baseUnit) * u) / Math.max(1, portions);
}
export type FicheCalc = {
  cost: number; costOut: number; missing: string[];
  priceTTC: number; htIn: number; htOut: number;
  ratioIn: number; ratioOut: number; marginIn: number; marginOut: number;
  minPriceIn: number; // prix TTC minimum pour tenir l'objectif
  hikes: Array<{ name: string; from: number; to: number; extra: number }>; // hausses récentes et leur effet par portion
};
/** Tous les chiffres d'une fiche. `avgPrice` = prix moyen encaissé (Zelty), utilisé sans prix de carte. */
export function computeFiche(f: Fiche, prices: Record<string, PriceRef>, avgPrice: number): FicheCalc {
  let cost = 0;
  const missing: string[] = [];
  const hikes: FicheCalc["hikes"] = [];
  for (const l of f.lines) {
    const c = lineCost(l, prices, f.portions);
    if (c === null) { missing.push(l.name); continue; }
    cost += c;
    const p = l.product ? prices[l.product] : undefined;
    if (p?.prev && p.prev > 0 && p.price > p.prev) {
      const pack = l.packSize && l.packSize > 0 ? l.packSize : 1;
      hikes.push({ name: l.name, from: p.prev / pack, to: p.price / pack, extra: r2((toBase(l.qty, l.unit, l.baseUnit) * (p.price - p.prev)) / pack / Math.max(1, f.portions)) });
    }
  }
  const priceTTC = f.priceOverride && f.priceOverride > 0 ? f.priceOverride : avgPrice;
  const htIn = priceTTC / (1 + f.tvaIn / 100), htOut = priceTTC / (1 + f.tvaOut / 100);
  const costOut = cost + (f.takeawayCost || 0);
  return {
    cost: r2(cost), costOut: r2(costOut), missing, priceTTC: r2(priceTTC), htIn: r2(htIn), htOut: r2(htOut),
    ratioIn: htIn ? cost / htIn : 0, ratioOut: htOut ? costOut / htOut : 0,
    marginIn: r2(htIn - cost), marginOut: r2(htOut - costOut),
    minPriceIn: r2((cost / TARGET_RATIO) * (1 + f.tvaIn / 100)),
    hikes,
  };
}
/** Dernier prix (et le précédent) de chaque produit de facture, par clé « fournisseur|produit ». */
export function latestPrices(lines: Array<{ date: string; supplier: string; product: string; unit: string; unitPrice: number }>): Record<string, PriceRef> {
  const out: Record<string, PriceRef> = {};
  for (const l of [...lines].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!(l.unitPrice > 0)) continue;
    const k = `${l.supplier}|${l.product}`;
    const cur = out[k];
    out[k] = cur && cur.price !== l.unitPrice
      ? { price: l.unitPrice, date: l.date, prev: cur.price, prevDate: cur.date, unit: l.unit, supplier: l.supplier }
      : { price: l.unitPrice, date: l.date, prev: cur?.prev, prevDate: cur?.prevDate, unit: l.unit, supplier: l.supplier };
  }
  return out;
}
