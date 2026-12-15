// Données des fiches techniques (côté serveur) : plats vendus, prix des factures, fiches enregistrées.
import { connected } from "./env";
import { readInvoiceLines } from "./connectors/google";
import { getDays, sumDays, getCategories, categoryOfItem, parisToday, type Category } from "./connectors/zelty";
import { kvGet } from "./store";
import { computeFiche, latestPrices, type Fiche, type FicheCalc, type PriceRef } from "./fiches";

export type DishStat = { dish: string; category: Category; qty: number; ca: number; avgPrice: number; takeawayShare: number };
const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const KEEP: Category[] = ["plats", "entrees", "desserts", "boissons", "autre"];

/** Plats vendus sur les 30 derniers jours (hors boutique et formules), triés par CA. */
export async function dishStats(days = 30): Promise<{ from: string; to: string; list: DishStat[]; total: number }> {
  const to = shift(parisToday(), -1), from = shift(to, -(days - 1));
  const s = sumDays(await getDays(from, to));
  const cats = await getCategories().catch(() => ({} as Record<string, Category>));
  const out: DishStat[] = [];
  for (const [dish, [qty, ca]] of Object.entries(s.items)) {
    const category = categoryOfItem(dish, cats);
    if (!KEEP.includes(category) || qty <= 0 || ca <= 0) continue;
    if (/^(vaisselle|epicerie|épicerie)$/i.test(dish.trim())) continue;
    const out1 = (s.itemsByMode?.takeaway?.[dish]?.[1] ?? 0) + (s.itemsByMode?.delivery?.[dish]?.[1] ?? 0);
    out.push({ dish, category, qty, ca: Math.round(ca * 100) / 100, avgPrice: Math.round((ca / qty) * 100) / 100, takeawayShare: ca ? out1 / ca : 0 });
  }
  out.sort((a, b) => b.ca - a.ca);
  return { from, to, list: out, total: Math.round(s.ca * 100) / 100 };
}

export async function invoicePrices(): Promise<Record<string, PriceRef>> {
  if (!connected.sheet()) return {};
  return latestPrices(await readInvoiceLines());
}

export const listFiches = () => kvGet<Record<string, Fiche>>("fiches", {});

/** Fiches + leurs chiffres, pour la liste, le bloc ratio et le chat. */
export async function fichesOverview(): Promise<{ stats: Awaited<ReturnType<typeof dishStats>>; fiches: Record<string, Fiche>; calcs: Record<string, FicheCalc>; prices: Record<string, PriceRef> }> {
  const [stats, fiches, prices] = await Promise.all([dishStats(), listFiches(), invoicePrices().catch(() => ({}))]);
  const calcs: Record<string, FicheCalc> = {};
  for (const [dish, f] of Object.entries(fiches)) {
    const st = stats.list.find((d) => d.dish === dish);
    calcs[dish] = computeFiche(f, prices, st?.avgPrice ?? 0);
  }
  return { stats, fiches, calcs, prices };
}
