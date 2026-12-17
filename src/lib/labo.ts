// Labo : plats associés, ingénierie de la carte, simulateur « et si… », carnet d'expériences.
import { getBaskets, getDays, getCategories, categoryOfItem, parisToday, PAIR_SEP, type Category, type DaySummary } from "./connectors/zelty";
import { applyIncidents, listIncidents } from "./incidents";
import { listClosures } from "./closures";
import { publicHoliday, schoolHoliday } from "./forecast";
import { dishStats, fichesOverview, type DishStat } from "./fichesData";
import { TARGET_RATIO } from "./fiches";

const shift = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const r2 = (n: number) => Math.round(n * 100) / 100;
const trimmedMean = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const t = s.length >= 5 ? s.slice(1, -1) : s; return t.reduce((a, b) => a + b, 0) / t.length; };
async function readAdjusted(from: string, to: string): Promise<Map<string, DaySummary>> {
  const m = new Map<string, DaySummary>();
  for (let x = from; x <= to; x = shift(x, 31)) { const z = shift(x, 30) < to ? shift(x, 30) : to; for (const { day, s } of await getDays(x, z)) m.set(day, s); }
  return applyIncidents(m);
}

// ---------- plats associés ----------
export type Pair = { a: string; b: string; together: number; support: number; confAB: number; confBA: number; lift: number };
/** Paires d'articles souvent commandées ensemble (pur, testé). `lift` > 1 : plus souvent ensemble que le hasard. */
export function rankPairs(b: { orders: number; items: Record<string, number>; pairs: Record<string, number> }, minTogether = 10, exclude: (n: string) => boolean = () => false): Pair[] {
  const out: Pair[] = [];
  for (const [k, n] of Object.entries(b.pairs)) {
    if (n < minTogether) continue;
    const [a, c] = k.split(PAIR_SEP);
    if (exclude(a) || exclude(c)) continue;
    const na = b.items[a] ?? 0, nc = b.items[c] ?? 0;
    if (!na || !nc) continue;
    out.push({ a, b: c, together: n, support: n / b.orders, confAB: n / na, confBA: n / nc, lift: (n * b.orders) / (na * nc) });
  }
  return out.sort((x, y) => y.lift - x.lift || y.together - x.together);
}
export async function pairsAnalysis(days = 60, opts: { cachedOnly?: boolean } = {}) {
  const to = shift(parisToday(), -1), from = shift(to, -(days - 1));
  const [b, cats] = await Promise.all([getBaskets(from, to, opts), getCategories().catch(() => ({} as Record<string, Category>))]);
  const cat = (n: string) => categoryOfItem(n, cats);
  const pairs = rankPairs(b, Math.max(8, Math.round(b.orders * 0.004)), (n) => cat(n) === "boutique" || /^(vaisselle|épicerie|epicerie)$/i.test(n));
  // Idées de formules : un plat avec une entrée, un dessert ou une boisson, nettement plus souvent ensemble que le hasard.
  const ideas = pairs.filter((p) => p.lift >= 1.2 && [cat(p.a), cat(p.b)].includes("plats") && [cat(p.a), cat(p.b)].some((c) => ["entrees", "desserts", "boissons"].includes(c)) && ![cat(p.a), cat(p.b)].includes("formules")).slice(0, 6);
  return { from, to, orders: b.orders, pairs: pairs.slice(0, 60), ideas, items: b.items, cats: Object.fromEntries(Object.keys(b.items).map((n) => [n, cat(n)])) };
}

// ---------- ingénierie de la carte ----------
export type MenuClass = "star" | "cheval" | "enigme" | "poids-mort" | "a-chiffrer";
export type MenuRow = { dish: string; category: string; qty: number; mix: number; price: number; margin: number | null; ratio: number | null; cls: MenuClass };
/** Méthode Kasavana-Smith (pur, testé) : populaire si sa part ≥ 70 % de la part moyenne ; rentable si sa marge ≥ la marge moyenne pondérée. */
export function classifyMenu(rows: Array<{ dish: string; category: string; qty: number; price: number; margin: number | null; ratio: number | null }>): { rows: MenuRow[]; popularityLine: number; marginLine: number | null } {
  const total = rows.reduce((a, r) => a + r.qty, 0) || 1;
  const popularityLine = rows.length ? (1 / rows.length) * 0.7 : 0;
  const known = rows.filter((r) => r.margin !== null);
  const marginLine = known.length ? known.reduce((a, r) => a + (r.margin as number) * r.qty, 0) / (known.reduce((a, r) => a + r.qty, 0) || 1) : null;
  return {
    popularityLine, marginLine,
    rows: rows.map((r) => {
      const mix = r.qty / total;
      const popular = mix >= popularityLine;
      const cls: MenuClass = r.margin === null || marginLine === null ? "a-chiffrer" : popular ? (r.margin >= marginLine ? "star" : "cheval") : r.margin >= marginLine ? "enigme" : "poids-mort";
      return { ...r, mix, cls };
    }).sort((a, b) => b.qty - a.qty),
  };
}
export async function menuEngineering(category = "plats", days = 30) {
  const o = await fichesOverview();
  const stats = days === 30 ? o.stats : await dishStats(days);
  const rows = stats.list.filter((d) => d.category === category).map((d) => {
    const c = o.calcs[d.dish], f = o.fiches[d.dish];
    const ok = f && f.lines.length && c && !c.missing.length;
    return { dish: d.dish, category: d.category, qty: d.qty, price: d.avgPrice, margin: ok ? c.marginIn : null, ratio: ok ? c.ratioIn : null };
  });
  return { ...classifyMenu(rows), from: stats.from, to: stats.to };
}

// ---------- simulateur ----------
export type SimInput = { dish: string; newPrice?: number; remove?: boolean; elasticity?: number; substitution?: number };
/** Effet par semaine d'un changement de prix (élasticité constante) ou d'un retrait (report sur la catégorie). Pur, testé. */
export function simulate(stat: DishStat, cost: number | null, tva: number, others: Array<{ qty: number; price: number; margin: number | null }>, inp: SimInput) {
  const perWeek = (stat.qty / 30) * 7;
  const ht = (p: number) => p / (1 + tva / 100);
  const unitCost = cost ?? ht(stat.avgPrice) * TARGET_RATIO;
  const before = { qty: perWeek, ca: perWeek * stat.avgPrice, margin: perWeek * (ht(stat.avgPrice) - unitCost) };
  if (inp.remove) {
    const s = inp.substitution ?? 0.6;
    const oq = others.reduce((a, o) => a + o.qty, 0) || 1;
    const avgPrice = others.reduce((a, o) => a + o.price * o.qty, 0) / oq || stat.avgPrice;
    const avgMargin = others.reduce((a, o) => a + (o.margin ?? ht(o.price) * (1 - TARGET_RATIO)) * o.qty, 0) / oq;
    const moved = perWeek * s;
    const after = { qty: 0, ca: moved * avgPrice, margin: moved * avgMargin };
    return { before, after, delta: { ca: r2(after.ca - before.ca), margin: r2(after.margin - before.margin) }, costEstimated: cost === null, note: `${Math.round(s * 100)} % des clients reportés sur les autres plats de la catégorie` };
  }
  const e = inp.elasticity ?? -0.8, p1 = inp.newPrice ?? stat.avgPrice;
  const q1 = perWeek * Math.pow(p1 / stat.avgPrice, e);
  const after = { qty: q1, ca: q1 * p1, margin: q1 * (ht(p1) - unitCost) };
  return { before, after, delta: { ca: r2(after.ca - before.ca), margin: r2(after.margin - before.margin) }, costEstimated: cost === null, note: `sensibilité au prix ${e}` };
}
export async function simulateDish(inp: SimInput) {
  const o = await fichesOverview();
  const stat = o.stats.list.find((d) => d.dish === inp.dish);
  if (!stat) throw new Error("Plat introuvable dans les ventes des 30 derniers jours");
  const f = o.fiches[inp.dish], c = o.calcs[inp.dish];
  const cost = f && c && !c.missing.length ? c.cost : null;
  const others = o.stats.list.filter((d) => d.category === stat.category && d.dish !== stat.dish).map((d) => ({ qty: d.qty, price: d.avgPrice, margin: o.calcs[d.dish] && !o.calcs[d.dish].missing.length && o.fiches[d.dish]?.lines.length ? o.calcs[d.dish].marginIn : null }));
  const pairs = await pairsAnalysis(60, { cachedOnly: true }).catch(() => null);
  const linked = pairs ? pairs.pairs.filter((p) => p.a === inp.dish || p.b === inp.dish).slice(0, 3).map((p) => ({ dish: p.a === inp.dish ? p.b : p.a, share: p.a === inp.dish ? p.confAB : p.confBA })) : [];
  return { dish: inp.dish, stat, ...simulate(stat, cost, f?.tvaIn ?? 10, others, inp), linked };
}

// ---------- carnet d'expériences ----------
const CAT_LABEL: Record<string, string> = { plats: "plats", entrees: "entrées", desserts: "desserts", boissons: "boissons", formules: "formules", boutique: "articles boutique", autre: "articles" };
export type Experiment = { id: string; title: string; kind: "prix" | "plat" | "formule" | "promo" | "communication" | "autre"; start: string; end?: string; dishes: string[]; note?: string; createdAt: string; verdicts: Verdict[] };
export type Measure = { label: string; actual: number; baseline: number; effect: number; unit: string };
export type Verdict = { at: string; days: number; level: "insuffisant" | "pas-net" | "probable" | "fort"; summary: string; measures: Measure[]; warnings: string[] };

/** Décision (pure, testée) à partir de l'effet mesuré, de la précision passée de la référence et du nombre de jours. */
export function decide(effect: number, bias: number, sd: number, days: number): { level: Verdict["level"]; z: number } {
  if (days < 7) return { level: "insuffisant", z: 0 };
  const se = sd / Math.sqrt(days) || 0.01;
  const z = Math.abs(effect - bias) / se;
  return { level: z >= 3 ? "fort" : z >= 2 ? "probable" : "pas-net", z };
}

export async function measureExperiment(exp: Experiment): Promise<Verdict> {
  const yesterday = shift(parisToday(), -1);
  const end = exp.end && exp.end < yesterday ? exp.end : yesterday;
  const [closures, incidents, cats] = await Promise.all([listClosures(), listIncidents(), getCategories().catch(() => ({} as Record<string, Category>))]);
  const isClosed = (d: string) => closures.some((c) => d >= c.from && d <= c.to);
  const all = await readAdjusted(shift(exp.start, -7 * 10), end);
  const ly = await readAdjusted(shift(exp.start, -364 - 7 * 10), shift(end, -364)).catch(() => new Map<string, DaySummary>());
  const metric = (s: DaySummary, k: string) => k === "ca" ? s.ca : k === "covers" ? s.covers : k === "avg" ? (s.orders ? s.ca / s.orders : 0) : (s.items[k]?.[0] ?? 0);
  const keys = ["ca", "covers", "avg", ...exp.dishes];
  // Les 6 mêmes jours de la semaine juste avant `ref` (jamais après) : la référence « sans changement ».
  const sameBefore = (d: string, ref: string) => { const diff = Math.round((Date.parse(d) - Date.parse(ref)) / 864e5); const last = shift(d, -7 * (Math.floor(diff / 7) + 1)); return Array.from({ length: 6 }, (_, i) => shift(last, -7 * i)); };
  // Référence d'un jour, ajustée de la saisonnalité vue l'an dernier (Noël, vacances…).
  const baseline = (d: string, k: string, ref: string) => {
    const same = sameBefore(d, ref).map((x) => all.get(x)).filter((s): s is DaySummary => !!s && s.orders > 0);
    const base = trimmedMean(same.map((s) => metric(s, k)));
    const lyDay = ly.get(shift(d, -364));
    const lySame = sameBefore(shift(d, -364), shift(ref, -364)).map((x) => ly.get(x)).filter((s): s is DaySummary => !!s && s.orders > 0);
    const lyBase = trimmedMean(lySame.map((s) => metric(s, k)));
    const season = lyDay && lyDay.orders && lySame.length >= 3 && lyBase > 0 && k !== "avg" ? Math.min(1.6, Math.max(0.6, metric(lyDay, k) / lyBase)) : 1;
    return base * season;
  };
  const post: string[] = [];
  for (let d = exp.start; d <= end; d = shift(d, 1)) { const s = all.get(d); if (s && s.orders > 0 && !isClosed(d)) post.push(d); }
  // Précision de la méthode sur les 4 semaines avant l'expérience (même calcul, rien n'avait changé).
  const preRef = shift(exp.start, -28), pre: string[] = [];
  for (let d = preRef; d < exp.start; d = shift(d, 1)) { const s = all.get(d); if (s && s.orders > 0 && !isClosed(d)) pre.push(d); }
  const measures: Measure[] = [];
  let main: { effect: number; bias: number; sd: number } | null = null;
  for (const k of keys) {
    const act = post.reduce((a, d) => a + metric(all.get(d)!, k), 0), bas = post.reduce((a, d) => a + baseline(d, k, exp.start), 0);
    if (!bas) continue;
    const errs = pre.map((d) => { const b = baseline(d, k, preRef); return b ? metric(all.get(d)!, k) / b - 1 : null; }).filter((x): x is number => x !== null);
    const bias = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
    const sd = errs.length > 2 ? Math.sqrt(errs.reduce((a, e) => a + (e - bias) ** 2, 0) / (errs.length - 1)) : 0.25;
    // La référence est corrigée de son erreur habituelle (vue sur les 4 semaines d'avant) : le tableau et le verdict disent la même chose.
    const fixed = bas * (1 + Math.max(-0.5, Math.min(0.5, bias)));
    const effect = act / fixed - 1;
    const label = k === "ca" ? "CA" : k === "covers" ? "Couverts" : k === "avg" ? "Ticket moyen" : `Ventes ${k}`;
    measures.push({ label, actual: r2(k === "avg" ? act / post.length : act), baseline: r2(k === "avg" ? fixed / post.length : fixed), effect: r2(effect * 100), unit: k === "ca" || k === "avg" ? "€" : "" });
    if ((exp.dishes.length ? k === exp.dishes[0] : k === "ca")) main = { effect, bias: 0, sd };
  }
  // Effet de bord : les autres plats de la même catégorie.
  if (exp.dishes.length) {
    const cat = categoryOfItem(exp.dishes[0], cats);
    const sumCat = (s: DaySummary) => Object.entries(s.items).filter(([n]) => !exp.dishes.includes(n) && categoryOfItem(n, cats) === cat).reduce((a, [, [q]]) => a + q, 0);
    const act = post.reduce((a, d) => a + sumCat(all.get(d)!), 0);
    const bas = post.reduce((a, d) => a + trimmedMean(sameBefore(d, exp.start).map((x) => all.get(x)).filter((s): s is DaySummary => !!s && s.orders > 0).map(sumCat)), 0);
    if (bas) measures.push({ label: `Autres ${CAT_LABEL[cat] ?? cat}`, actual: Math.round(act), baseline: Math.round(bas), effect: r2((act / bas - 1) * 100), unit: "" });
  }
  const warnings: string[] = [];
  const hol = post.filter((d) => schoolHoliday(d) || publicHoliday(d)).length;
  if (hol) warnings.push(`${hol} jour${hol > 1 ? "s" : ""} de vacances ou fériés dans la période`);
  const inc = incidents.filter((i) => i.date >= exp.start && i.date <= end).length;
  if (inc) warnings.push(`${inc} incident${inc > 1 ? "s" : ""} pendant l'expérience (pris en compte)`);
  const dec = main ? decide(main.effect, main.bias, main.sd, post.length) : { level: "insuffisant" as const, z: 0 };
  const eff = main ? Math.round((main.effect - main.bias) * 100) : 0;
  const target = exp.dishes[0] ? `les ventes de ${exp.dishes[0]}` : "le CA";
  const summary = dec.level === "insuffisant" ? `Pas encore assez de données : ${post.length} jour${post.length > 1 ? "s" : ""} ouvert${post.length > 1 ? "s" : ""} mesuré${post.length > 1 ? "s" : ""}, il en faut au moins 7 (idéalement 14 à 21) pour savoir si le changement y est pour quelque chose.`
    : dec.level === "pas-net" ? `Pas d'effet net pour l'instant sur ${target} (${eff >= 0 ? "+" : ""}${eff} %, dans la marge habituelle des variations). ${post.length < 21 ? "À revoir dans une à deux semaines." : "Le changement ne semble pas faire de différence."}`
    : `${dec.level === "fort" ? "Effet net" : "Effet probablement réel"} sur ${target} : ${eff >= 0 ? "+" : ""}${eff} % par rapport à ce qui était attendu sans le changement (${post.length} jours mesurés).`;
  return { at: new Date().toISOString(), days: post.length, level: dec.level, summary, measures, warnings };
}
