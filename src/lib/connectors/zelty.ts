// Client Zelty (caisse). Côté serveur uniquement.
// - L'API accepte ~1 requête/seconde : toutes les requêtes passent par une file, avec reprise sur 429.
// - Les journées terminées ne changent plus : leur résumé est gardé dans le stockage (kv) et
//   n'est téléchargé qu'une fois. Seule la journée en cours est relue (cache de 2 minutes).
// - Montants Zelty en centimes ; heures prises telles quelles dans created_at (heure de Paris).
import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { env } from "../env";
import { kvDelete, kvGet, kvGetMany, kvSet } from "../store";

type Json = Record<string, unknown>;

/** Résumé d'une journée de caisse. */
export type DaySummary = {
  ca: number;
  orders: number;
  covers: number;
  hours: number[]; // nombre de commandes par heure (0-23)
  hoursCa: number[]; // CA par heure
  hoursCovers: number[]; // couverts par heure
  items: Record<string, [number, number]>; // nom -> [quantité, CA €]
  itemsByMode: Record<string, Record<string, [number, number]>>; // mode -> nom -> [quantité, CA €]
  modes: Record<string, [number, number, number]>; // mode Zelty (eat_in, takeaway, delivery…) -> [commandes, CA €, couverts]
  caHT: number; // CA hors taxes
  taxes: Record<string, [number, number]>; // taux TVA (ex. "10") -> [base HT €, TVA €]
  payments: Record<string, number>; // mode de règlement (CB, Espèces, Ticket resto…) -> montant €
  check?: string; // donnée pas sûre (écart avec la clôture Z, journée pas encore clôturée…)
};

// Avertissements de fiabilité relevés pendant le calcul d'une source (voir getSource).
export const dataChecks = new AsyncLocalStorage<Set<string>>();
const flag = (msg: string) => dataChecks.getStore()?.add(msg);

const emptyDay = (): DaySummary => ({ ca: 0, orders: 0, covers: 0, hours: Array(24).fill(0), hoursCa: Array(24).fill(0), hoursCovers: Array(24).fill(0), items: {}, itemsByMode: {}, modes: {}, caHT: 0, taxes: {}, payments: {} });
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" ? Number(v) || 0 : 0);

// ---------- file d'attente + reprise ----------
let queue: Promise<unknown> = Promise.resolve();
let last = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function zeltyGet(path: string, params: Record<string, string> | Array<[string, string]>): Promise<Json> {
  const run = async (): Promise<Json> => {
    const url = new URL(env.zeltyBase.replace(/\/$/, "") + path);
    (Array.isArray(params) ? params : Object.entries(params)).forEach(([k, v]) => url.searchParams.append(k, v));
    for (let attempt = 0; attempt < 6; attempt++) {
      const wait = last + 1100 - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const res = await fetch(url, { headers: { Authorization: `Bearer ${env.zeltyKey}`, Accept: "application/json" }, cache: "no-store" });
      if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`Zelty ${res.status} sur ${path}`);
      return (await res.json()) as Json;
    }
    throw new Error("Zelty limite les requêtes, réessaie dans une minute");
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

// Format du paramètre "expand" pour avoir les articles ET les règlements : détecté au premier appel.
type ExpandStyle = (base: Array<[string, string]>) => Array<[string, string]>;
const EXPAND_STYLES: ExpandStyle[] = [
  (b) => [...b, ["expand[]", "items"], ["expand[]", "transactions"]],
  (b) => [...b, ["expand", "items,transactions"]],
  (b) => [...b, ["expand", "items"], ["expand", "transactions"]],
];
let expandStyle: ExpandStyle | null = null;

async function page(params: Record<string, string>, offset: number): Promise<Json[]> {
  const base: Array<[string, string]> = [...Object.entries(params), ["limit", "200"], ["offset", String(offset)]];
  const get = async (st: ExpandStyle) => ((await zeltyGet("/orders", st(base))).orders as Json[]) ?? [];
  if (expandStyle) return get(expandStyle);
  let first: Json[] | null = null;
  for (const st of EXPAND_STYLES) {
    const list = await get(st);
    first ??= list;
    if (!list.length) return list;
    if (list.some((o) => Array.isArray(o.items)) && list.some((o) => Array.isArray(o.transactions))) { expandStyle = st; return list; }
  }
  expandStyle = EXPAND_STYLES[0];
  return first ?? [];
}

async function listOrders(params: Record<string, string>): Promise<Json[]> {
  const out: Json[] = [];
  for (let offset = 0; offset < 20000; offset += 200) {
    const list = await page(params, offset);
    out.push(...list);
    if (list.length < 200) break;
  }
  return out;
}

// ---------- résumés ----------
function addOrder(days: Map<string, DaySummary>, o: Json) {
  if (o.status === "cancelled") return;
  const created = String(o.created_at ?? "");
  const day = created.slice(0, 10);
  if (!day) return;
  const d = days.get(day) ?? emptyDay();
  const amount = num((o.price as Json)?.final_amount_inc_tax) / 100;
  const seats = num(o.seats ?? o.covers);
  d.ca += amount;
  d.orders += 1;
  d.covers += seats;
  d.caHT += num((o.price as Json)?.final_amount_exc_tax) / 100;
  // TVA par taux, depuis les articles ; ramenée au total du ticket s'il y a une remise globale.
  const perRate: Record<string, [number, number]> = {};
  let itemsTtc = 0;
  for (const it of (o.items ?? []) as Json[]) {
    const pr = (it.price as Json) ?? {};
    const ttc = num(pr.final_amount_inc_tax) / 100;
    const tax = (pr.tax as Json) ?? {};
    const rate = String(num(tax.tax_rate) / 100);
    const tva = num(tax.tax_amount) / 100;
    const cur = perRate[rate] ?? [0, 0];
    perRate[rate] = [cur[0] + ttc, cur[1] + tva];
    itemsTtc += ttc;
  }
  const ratio = itemsTtc > 0 ? amount / itemsTtc : 1;
  for (const [rate, [ttc, tva]] of Object.entries(perRate)) {
    const cur = d.taxes[rate] ?? [0, 0];
    d.taxes[rate] = [cur[0] + (ttc - tva) * ratio, cur[1] + tva * ratio];
  }
  for (const t of (o.transactions ?? []) as Json[]) {
    // Le nom du moyen de paiement n'est pas toujours fourni : on garde alors son numéro (#19862), traduit à l'export.
    const named = typeof t.method === "string" ? t.method : (t.method as Json)?.name ?? t.method_name;
    const method = named ? String(named) : t.id_transaction_method ? `#${t.id_transaction_method}` : "Autre";
    d.payments[method] = (d.payments[method] ?? 0) + num(t.price ?? t.amount) / 100;
  }
  const mode = String(o.mode ?? "autre");
  const m = d.modes[mode] ?? [0, 0, 0];
  d.modes[mode] = [m[0] + 1, m[1] + amount, m[2] + seats];
  const h = Number(created.slice(11, 13));
  if (h >= 0 && h < 24) { d.hours[h] += 1; d.hoursCa[h] += amount; d.hoursCovers[h] += seats; }
  for (const it of (o.items ?? []) as Json[]) {
    const name = String(it.name ?? "?");
    const ttc = num((it.price as Json)?.final_amount_inc_tax) / 100;
    const cur = d.items[name] ?? [0, 0];
    d.items[name] = [cur[0] + 1, cur[1] + ttc];
    const bm = (d.itemsByMode[mode] ??= {});
    const cm = bm[name] ?? [0, 0];
    bm[name] = [cm[0] + 1, cm[1] + ttc];
  }
  days.set(day, d);
}

const round = (d: DaySummary): DaySummary => ({
  ...d,
  ca: Math.round(d.ca * 100) / 100,
  items: Object.fromEntries(Object.entries(d.items).map(([k, [q, t]]) => [k, [q, Math.round(t * 100) / 100]])),
  itemsByMode: Object.fromEntries(Object.entries(d.itemsByMode).map(([m, it]) => [m, Object.fromEntries(Object.entries(it).map(([k, [q, t]]) => [k, [q, Math.round(t * 100) / 100]]))])),
  modes: Object.fromEntries(Object.entries(d.modes).map(([k, [n, t, c]]) => [k, [n, Math.round(t * 100) / 100, c]])),
  hoursCa: d.hoursCa.map((v) => Math.round(v * 100) / 100),
  caHT: Math.round(d.caHT * 100) / 100,
  taxes: Object.fromEntries(Object.entries(d.taxes).map(([k, [b, t]]) => [k, [Math.round(b * 100) / 100, Math.round(t * 100) / 100]])),
  payments: Object.fromEntries(Object.entries(d.payments).map(([k, v]) => [k, Math.round(v * 100) / 100])),
});

/** Heure de Paris (0-23). Le format français écrit « 18 h » : on lit le chiffre en format numérique. */
export const parisHour = (d = new Date()) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(d));
export const parisToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
const frDay = (iso: string) => iso.split("-").reverse().join("/");
const addDays = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Journées terminées déjà lues par ce serveur (elles ne changent plus).
const dayMem = new Map<string, DaySummary>();
// v5 : modes, heures, TVA par taux et modes de règlement (export comptable).
// v6 : + articles par mode de vente (sur place / à emporter).
const dayKey = (iso: string) => `zelty:day:v6:${iso}`;

let todayCache: { at: number; day: string; value: DaySummary } | null = null;

/** Bouton « Actualiser » : relit la journée en cours (au plus une fois toutes les 20 s, pour ménager Zelty). */
export function forgetToday() {
  todayMaxAge = 20_000;
  if (todayCache && Date.now() - todayCache.at > 20_000) todayCache = null;
}

/** Journée en cours : commandes fermées pas encore clôturées (noz) + commandes ouvertes. */
let todayInFlight: Promise<DaySummary> | null = null;

let todayMaxAge = 120_000;

function today(): Promise<DaySummary> {
  const day = parisToday();
  if (todayCache && todayCache.day === day && Date.now() - todayCache.at < todayMaxAge) return Promise.resolve(todayCache.value);
  // Plusieurs blocs demandent le jour en même temps : un seul téléchargement, partagé entre les serveurs.
  if (!todayInFlight) todayInFlight = sharedToday(day).finally(() => { todayInFlight = null; todayMaxAge = 120_000; });
  return todayInFlight;
}

async function sharedToday(day: string): Promise<DaySummary> {
  type Shared = { day: string; at: number; value: DaySummary };
  const fresh = (x: Shared | null) => !!x && x.day === day && Date.now() - x.at < todayMaxAge;
  const shared = await kvGet<Shared | null>("zelty:today", null);
  if (fresh(shared)) { todayCache = shared; return shared!.value; }
  // Affichage immédiat : le dernier chiffre connu (moins de 15 min) est rendu tout de suite,
  // la caisse est relue en arrière-plan. « Actualiser » (todayMaxAge court) attend, lui, le chiffre frais.
  if (shared && shared.day === day && todayMaxAge >= 120_000 && Date.now() - shared.at < 15 * 60_000) {
    todayCache = shared;
    const refresh = () => refreshToday(day).catch(() => {});
    try { after(refresh); } catch { void refresh(); }
    return shared.value;
  }
  return refreshToday(day);
}

async function refreshToday(day: string): Promise<DaySummary> {
  type Shared = { day: string; at: number; value: DaySummary };
  // Un autre serveur est déjà en train de lire la caisse : on attend son résultat (20 s max).
  const lock = await kvGet<number>("zelty:today:lock", 0);
  if (Date.now() - lock < 25_000) {
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      const x = await kvGet<Shared | null>("zelty:today", null);
      if (x && x.day === day && x.at > lock - 1000) { todayCache = x; return x.value; }
    }
  }
  await kvSet("zelty:today:lock", Date.now());
  try {
    const value = await loadToday(day);
    await kvSet("zelty:today", { day, at: Date.now(), value });
    return value;
  } finally {
    await kvSet("zelty:today:lock", 0);
  }
}

async function loadToday(day: string): Promise<DaySummary> {
  // Journée en cours = tickets déjà clôturés (Z fait) + fermés pas encore clôturés + encore ouverts.
  // Chaque ticket n'est compté qu'une fois, quel que soit l'endroit où Zelty le range.
  const days = new Map<string, DaySummary>();
  const seen = new Set<string>();
  const add = (list: Json[]) => { for (const o of list) { const id = String(o.id ?? ""); if (id && seen.has(id)) continue; if (id) seen.add(id); addOrder(days, o); } };
  add(await listOrders({ from: day, to: day }));
  add(await listOrders({ noz: "1" }));
  add(await listOrders({ opened: "1" }));
  const value = round(days.get(day) ?? emptyDay());
  todayCache = { at: Date.now(), day, value };
  return value;
}

/** Résumés jour par jour entre deux dates incluses (AAAA-MM-JJ). */
export async function getDays(from: string, to: string): Promise<Array<{ day: string; s: DaySummary }>> {
  const todayIso = parisToday();
  const wanted: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) wanted.push(d);

  const result = new Map<string, DaySummary>();
  const missing: string[] = [];
  // Journées terminées : d'abord la mémoire du serveur, puis une seule lecture groupée du stockage.
  const past = wanted.filter((d) => d < todayIso);
  const notInMem = past.filter((d) => !dayMem.has(d));
  const saved = await kvGetMany<DaySummary>(notInMem.map(dayKey));
  for (const d of past) {
    const v = dayMem.get(d) ?? saved[dayKey(d)];
    if (v) { result.set(d, v); dayMem.set(d, v); if (v.check) flag(`${frDay(d)} : ${v.check}`); } else missing.push(d);
  }

  // Un seul téléchargement à la fois (plusieurs blocs se chargent en parallèle) :
  // si un autre appel est déjà en train de remplir le cache, on attend ses résultats.
  if (missing.length) {
    const lock = await kvGet<number>("zelty:sync", 0);
    if (Date.now() - lock < 120_000) {
      for (let t = 0; t < 40 && missing.length; t++) {
        await sleep(3000);
        for (let j = missing.length - 1; j >= 0; j--) {
          const saved = await kvGet<DaySummary | null>(dayKey(missing[j]), null);
          if (saved) { result.set(missing[j], saved); missing.splice(j, 1); }
        }
        if (Date.now() - (await kvGet<number>("zelty:sync", 0)) > 120_000) break;
      }
    }
    if (missing.length) await kvSet("zelty:sync", Date.now());
  }

  let noz: Json[] | undefined;
  // Télécharge les jours manquants par fenêtres de 31 jours max, puis les garde.
  for (let i = 0; i < missing.length; ) {
    const start = missing[i];
    let end = start;
    while (i + 1 < missing.length && missing[i + 1] <= addDays(start, 30)) end = missing[++i];
    i++;
    const days = new Map<string, DaySummary>();
    for (const o of await listOrders({ from: start, to: end })) addOrder(days, o);
    // Contrôle : chaque journée doit retomber sur sa clôture Z (à 1 € près) avant d'être gardée pour de bon.
    const closures = await getClosures(start, end).catch(() => null);
    const recent = addDays(todayIso, -3);
    for (let d = start; d <= end; d = addDays(d, 1)) {
      if (!closures) { const s = round(days.get(d) ?? emptyDay()); s.check = "clôtures Z illisibles, chiffre non vérifié"; flag(`${frDay(d)} : ${s.check}`); result.set(d, s); continue; }
      const zc = closures[d];
      if (!zc && d >= recent) {
        // Journée pas encore clôturée : on ajoute les tickets fermés hors Z, sans la garder en mémoire.
        noz ??= await listOrders({ noz: "1" });
        const seen = new Set<string>();
        for (const o of noz) { const id = String(o.id ?? ""); if (String(o.created_at ?? "").slice(0, 10) === d && !seen.has(id)) { seen.add(id); addOrder(days, o); } }
        const s = round(days.get(d) ?? emptyDay());
        result.set(d, s);
        if (s.orders) { s.check = "journée pas encore clôturée (Z), chiffre provisoire"; flag(`${frDay(d)} : ${s.check}`); continue; }
        dayMem.set(d, s); // jour fermé : rien à attendre
        await kvSet(dayKey(d), s);
        continue;
      }
      const s = round(days.get(d) ?? emptyDay());
      if (zc && Math.abs(s.ca - zc.ttc) > 1) {
        s.check = `écart de ${(s.ca - zc.ttc).toFixed(2).replace(".", ",")} € avec la clôture Z (${zc.ttc.toFixed(2).replace(".", ",")} €)`;
        flag(`${frDay(d)} : ${s.check}`);
        result.set(d, s);
        continue; // pas gardée : relue la prochaine fois
      }
      if (!zc && s.orders > 0) { s.check = "ventes sans clôture Z ce jour-là"; flag(`${frDay(d)} : ${s.check}`); }
      result.set(d, s);
      dayMem.set(d, s);
      await kvSet(dayKey(d), s);
    }
    await kvSet("zelty:sync", Date.now());
  }

  if (missing.length) await kvSet("zelty:sync", 0);
  if (to >= todayIso && from <= todayIso) result.set(todayIso, await today());
  return wanted.map((day) => ({ day, s: result.get(day) ?? emptyDay() }));
}

export function sumDays(list: Array<{ s: DaySummary }>): DaySummary {
  const out = emptyDay();
  for (const { s } of list) {
    out.ca += s.ca; out.orders += s.orders; out.covers += s.covers;
    s.hours.forEach((n, h) => (out.hours[h] += n));
    (s.hoursCa ?? []).forEach((n, h) => (out.hoursCa[h] += n));
    (s.hoursCovers ?? []).forEach((n, h) => (out.hoursCovers[h] += n));
    for (const [m, it] of Object.entries(s.itemsByMode ?? {})) {
      const om = (out.itemsByMode[m] ??= {});
      for (const [k, [q, t]] of Object.entries(it)) { const c = om[k] ?? [0, 0]; om[k] = [c[0] + q, c[1] + t]; }
    }
    for (const [k, [q, t]] of Object.entries(s.items)) {
      const cur = out.items[k] ?? [0, 0];
      out.items[k] = [cur[0] + q, cur[1] + t];
    }
    out.caHT += s.caHT ?? 0;
    for (const [k, [b, t]] of Object.entries(s.taxes ?? {})) { const cur = out.taxes[k] ?? [0, 0]; out.taxes[k] = [cur[0] + b, cur[1] + t]; }
    for (const [k, v] of Object.entries(s.payments ?? {})) out.payments[k] = (out.payments[k] ?? 0) + v;
    for (const [k, [n, t, c]] of Object.entries(s.modes ?? {})) {
      const cur = out.modes[k] ?? [0, 0, 0];
      out.modes[k] = [cur[0] + n, cur[1] + t, cur[2] + c];
    }
  }
  return out;
}

// ---------- catégories du catalogue (plats, boissons, desserts…) ----------
// Déduites de l'arbre des catégories Zelty : Bar → boissons (sauf Desserts), Entrée, Plats/Poissons, Boutique.
export type Category = "entrees" | "plats" | "formules" | "boissons" | "desserts" | "boutique" | "autre";
export const CATEGORY_LABEL: Record<Category, string> = {
  entrees: "Entrées", plats: "Plats", formules: "Formules", boissons: "Boissons", desserts: "Desserts", boutique: "Boutique", autre: "Autre",
};

type Tag = { id: number; name: string; id_parent: number | null };
type Dish = { id: number; name: string; tags?: number[] };
type Catalog = { at: number; map: Record<string, Category>; tags: Record<string, string[]>; tagNames: string[] };
let catalogMem: Catalog | null = null;
const normName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function categoryOfTags(tagIds: number[], tags: Map<number, Tag>): Category {
  const found = new Set<Category>();
  for (const id of tagIds) {
    const chain: string[] = [];
    for (let t = tags.get(id), guard = 0; t && guard < 6; t = t.id_parent ? tags.get(t.id_parent) : undefined, guard++) chain.push(normName(t.name));
    if (chain.some((n) => n.startsWith("dessert"))) found.add("desserts");
    else if (chain.some((n) => n === "bar" || n === "boissons" || n === "softs" || n === "bieres" || n === "vins" || n === "alcool" || n === "whiskies" || n === "the/cafe" || n === "aperitif")) found.add("boissons");
    else if (chain.some((n) => n.startsWith("entree"))) found.add("entrees");
    else if (chain.some((n) => n === "plats" || n === "poissons")) found.add("plats");
    else if (chain.some((n) => n === "boutique" || n === "epicerie")) found.add("boutique");
  }
  for (const c of ["desserts", "boissons", "entrees", "plats", "boutique"] as Category[]) if (found.has(c)) return c;
  return "autre";
}

/** Catalogue Zelty : nom de plat (normalisé) → catégorie et noms de ses catégories Zelty. Gardé 24 h. */
export async function getCatalog(): Promise<Catalog> {
  if (catalogMem && Date.now() - catalogMem.at < 86_400_000) return catalogMem;
  const saved = await kvGet<Catalog | null>("zelty:catalog:v3", null);
  if (saved && Date.now() - saved.at < 86_400_000) { catalogMem = saved; return saved; }
  const tagRes = await zeltyGet("/catalog/tags", { show_all: "1", all_restaurants: "1" });
  const tags = new Map<number, Tag>(((tagRes.tags ?? []) as Tag[]).map((t) => [t.id, t]));
  const chainNames = (id: number) => { const out: string[] = []; for (let t = tags.get(id), g = 0; t && g < 6; t = t.id_parent ? tags.get(t.id_parent) : undefined, g++) out.push(t.name); return out; };
  const map: Record<string, Category> = {};
  const dishTags: Record<string, string[]> = {};
  for (let offset = 0; offset < 20000; offset += 2500) {
    const res = await zeltyGet("/catalog/dishes", { limit: "2500", offset: String(offset), show_all: "1", all_restaurants: "1" });
    const list = (res.dishes ?? []) as Dish[];
    for (const d of list) {
      const k = normName(d.name);
      const c = categoryOfTags(d.tags ?? [], tags);
      if (c !== "autre" || !map[k]) map[k] = c; // un doublon sans catégorie n'écrase pas une catégorie connue
      const names = [...new Set((d.tags ?? []).flatMap(chainNames))];
      if (names.length) dishTags[k] = [...new Set([...(dishTags[k] ?? []), ...names])];
    }
    if (list.length < 2500) break;
  }
  // Les formules (menus Zelty) forment leur propre catégorie.
  try {
    const res = await zeltyGet("/catalog/menus", { limit: "2500", show_all: "1", all_restaurants: "1" });
    for (const m of (res.menus ?? []) as Dish[]) map[normName(m.name)] = "formules";
  } catch { /* pas de menus : on garde le reste */ }
  const value: Catalog = { at: Date.now(), map, tags: dishTags, tagNames: [...new Set([...tags.values()].map((t) => t.name))].sort((a, b) => a.localeCompare(b, "fr")) };
  catalogMem = value;
  await kvSet("zelty:catalog:v3", value);
  return value;
}
export async function getCategories(): Promise<Record<string, Category>> {
  return (await getCatalog()).map;
}
export const normalize = normName;

// Secours par mots-clés quand un article n'a pas de catégorie dans Zelty.
const KEYWORDS: Array<[RegExp, Category]> = [
  [/\b(cafe|the|jus|coca|soda|eau|limonade|ramune|biere|kirin|asahi|sapporo|sake|vin|champagne|whisky|cocktail|umeshu|calpis|perrier|ginger)\b/, "boissons"],
  [/\b(mochi|glace|panna|creme brulee|dessert|patisserie|dorayaki|daifuku|tiramisu)\b/, "desserts"],
  [/\bmenu\b/, "formules"],
];
export const categoryOfItem = (name: string, map: Record<string, Category>): Category => {
  const k = normName(name);
  const c = map[k];
  if (c && c !== "autre") return c;
  return KEYWORDS.find(([re]) => re.test(k))?.[1] ?? "autre";
};

/** Clôtures de caisse (Z) : CA et TVA officiels par jour, pour contrôler l'export comptable. */
export async function getClosures(from: string, to: string): Promise<Record<string, { ttc: number; tva: number }>> {
  let list = ((await zeltyGet("/closures", { after: from, before: to, limit: "500" })).closures ?? []) as Json[];
  if (!list.some((c) => String(c.date ?? "") >= from && String(c.date ?? "") <= to)) {
    list = ((await zeltyGet("/closures", { from, to, limit: "500" })).closures ?? []) as Json[];
  }
  const out: Record<string, { ttc: number; tva: number }> = {};
  for (const c of list) {
    const day = String(c.date ?? "").slice(0, 10);
    if (!day || day < from || day > to) continue;
    const cur = out[day] ?? { ttc: 0, tva: 0 };
    out[day] = { ttc: cur.ttc + num(c.turnover) / 100, tva: cur.tva + num(c.taxes) / 100 };
  }
  return out;
}

// Noms des moyens de paiement (relevés dans la caisse) en secours si l'API ne donne pas la liste.
const KNOWN_METHODS: Record<string, string> = { "19861": "Espèces", "19862": "CB", "19863": "Ticket restaurant", "20953": "CB manuel", "21331": "CB en ligne" };
let methodsMem: Record<string, string> | null = null;

/** Numéro → nom des moyens de paiement Zelty. */
export async function getPaymentMethods(): Promise<Record<string, string>> {
  if (methodsMem) return methodsMem;
  const map: Record<string, string> = { ...KNOWN_METHODS };
  for (const path of ["/transaction_methods", "/transactions/methods", "/payment_methods"]) {
    try {
      const res = await zeltyGet(path, {});
      const list = (res.transaction_methods ?? res.methods ?? res.payment_methods ?? res.data ?? []) as Json[];
      if (Array.isArray(list) && list.length) { for (const m of list) if (m.id && m.name) map[String(m.id)] = String(m.name); break; }
    } catch { /* chemin suivant */ }
  }
  methodsMem = map;
  return map;
}
export const methodName = (key: string, map: Record<string, string>) => (key.startsWith("#") ? map[key.slice(1)] ?? `Moyen n°${key.slice(1)}` : key === "Espèce" ? "Espèces" : key);

// ---------- tickets clients (duplicata) ----------
export type TicketLine = { name: string; qty: number; unit: number; total: number; rate: number; options: string[] };
export type Ticket = {
  id: string; ref: string; createdAt: string; closedAt?: string; mode: string; seats: number;
  ttc: number; ht: number; discount: number;
  lines: TicketLine[];
  taxes: Array<{ rate: number; base: number; tva: number; ttc: number }>;
  payments: Array<{ method: string; amount: number }>;
};

export function toTicket(o: Json, methods: Record<string, string>): Ticket {
  const ttc = num((o.price as Json)?.final_amount_inc_tax) / 100;
  const groups = new Map<string, TicketLine>();
  const perRate = new Map<number, [number, number]>();
  let original = 0, itemsTtc = 0;
  for (const it of (o.items ?? []) as Json[]) {
    const pr = (it.price as Json) ?? {};
    const final = num(pr.final_amount_inc_tax) / 100;
    original += num(pr.original_amount_inc_tax ?? pr.final_amount_inc_tax) / 100;
    itemsTtc += final;
    const tax = (pr.tax as Json) ?? {};
    const rate = num(tax.tax_rate) / 100;
    const cur = perRate.get(rate) ?? [0, 0];
    perRate.set(rate, [cur[0] + final, cur[1] + num(tax.tax_amount) / 100]);
    const options = ((it.modifiers ?? []) as Json[]).map((m) => String(m.name ?? "")).filter(Boolean);
    const key = `${it.name}|${final}|${options.join(",")}`;
    const g = groups.get(key) ?? { name: String(it.name ?? "Article"), qty: 0, unit: final, total: 0, rate, options };
    g.qty += 1; g.total += final;
    groups.set(key, g);
  }
  // Remise globale éventuelle : la TVA est ramenée au total réellement payé.
  const ratio = itemsTtc > 0 ? ttc / itemsTtc : 1;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const taxes = [...perRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, [t, v]]) => ({ rate, ttc: r2(t * ratio), tva: r2(v * ratio), base: r2((t - v) * ratio) }));
  const payments = ((o.transactions ?? []) as Json[]).map((t) => {
    const named = typeof t.method === "string" ? t.method : (t.method as Json)?.name ?? t.method_name;
    const key = named ? String(named) : t.id_transaction_method ? `#${t.id_transaction_method}` : "Autre";
    return { method: methodName(key, methods), amount: r2(num(t.price ?? t.amount) / 100) };
  });
  return {
    id: String(o.id ?? ""), ref: String(o.display_id ?? o.ref ?? o.id ?? ""), createdAt: String(o.created_at ?? ""), closedAt: o.closed_at ? String(o.closed_at) : undefined,
    mode: String(o.mode ?? ""), seats: num(o.seats ?? o.covers), ttc: r2(ttc), ht: r2(num((o.price as Json)?.final_amount_exc_tax) / 100),
    discount: r2(Math.max(0, original - ttc)),
    lines: [...groups.values()].map((g) => ({ ...g, total: r2(g.total) })),
    taxes, payments,
  };
}

/** Tickets d'un jour dont le montant correspond (au centime), sinon les plus proches (± 2 €). */
export async function findTickets(day: string, amount: number): Promise<{ exact: boolean; tickets: Ticket[] }> {
  const seen = new Set<string>();
  const orders: Json[] = [];
  const add = (list: Json[]) => { for (const o of list) { const id = String(o.id ?? ""); if (o.status === "cancelled" || String(o.created_at ?? "").slice(0, 10) !== day || seen.has(id)) continue; seen.add(id); orders.push(o); } };
  add(await listOrders({ from: day, to: day }));
  const yesterday = (() => { const d = new Date(parisToday() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
  if (day >= yesterday) { add(await listOrders({ noz: "1" })); add(await listOrders({ opened: "1" })); }
  const methods = await getPaymentMethods().catch(() => ({} as Record<string, string>));
  const cents = Math.round(amount * 100);
  const total = (o: Json) => num((o.price as Json)?.final_amount_inc_tax);
  const exact = orders.filter((o) => total(o) === cents);
  if (exact.length) return { exact: true, tickets: exact.map((o) => toTicket(o, methods)) };
  const near = orders.filter((o) => Math.abs(total(o) - cents) <= 200).sort((a, b) => Math.abs(total(a) - cents) - Math.abs(total(b) - cents)).slice(0, 5);
  return { exact: false, tickets: near.map((o) => toTicket(o, methods)) };
}

/** Vérifie les journées déjà gardées contre les clôtures Z (tâche du matin) ; efface celles qui ne collent pas. */
export async function auditDays(days = 120): Promise<{ checked: number; fixed: string[] }> {
  const todayIso = parisToday();
  const fixed: string[] = [];
  let checked = 0;
  for (let end = addDays(todayIso, -1); end > addDays(todayIso, -days); end = addDays(end, -31)) {
    const start = addDays(end, -30);
    const closures = await getClosures(start, end);
    const list: string[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) list.push(d);
    const saved = await kvGetMany<DaySummary>(list.map(dayKey));
    for (const d of list) {
      const s = saved[dayKey(d)];
      if (!s) continue;
      checked++;
      const zc = closures[d];
      if ((zc && Math.abs(s.ca - zc.ttc) > 1) || (!zc && s.orders === 0 && d >= addDays(todayIso, -3))) {
        await kvDelete(dayKey(d));
        dayMem.delete(d);
        fixed.push(d);
      }
    }
  }
  if (fixed.length) await getDays(fixed[fixed.length - 1], fixed[0]).catch(() => {});
  return { checked, fixed };
}

/** Résumés par jour d'une liste de commandes Zelty (sert aux tests et aux recalculs). */
export function summarize(orders: Array<Record<string, unknown>>): Record<string, DaySummary> {
  const days = new Map<string, DaySummary>();
  for (const o of orders) addOrder(days, o);
  return Object.fromEntries([...days.entries()].map(([d, s]) => [d, round(s)]));
}

// ---------- paniers (plats commandés ensemble) ----------
export type Basket = { orders: number; items: Record<string, number>; pairs: Record<string, number> };
export const PAIR_SEP = "\u0001";
/** Panier d'une liste de commandes : nombre de tickets contenant chaque article et chaque paire d'articles (pur, testé). */
export function basketOf(orders: Json[]): Basket {
  const b: Basket = { orders: 0, items: {}, pairs: {} };
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    const names = [...new Set(((o.items ?? []) as Json[]).map((it) => String(it.name ?? "").trim()).filter(Boolean))].sort();
    if (!names.length) continue;
    b.orders++;
    for (const n of names) b.items[n] = (b.items[n] ?? 0) + 1;
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) { const k = names[i] + PAIR_SEP + names[j]; b.pairs[k] = (b.pairs[k] ?? 0) + 1; }
  }
  return b;
}
/** Paniers jour par jour (gardés une fois la journée passée), additionnés sur la période. */
/** `cachedOnly` : n'appelle pas Zelty, se contente des jours déjà en cache (réponse immédiate). */
export async function getBaskets(from: string, to: string, opts: { cachedOnly?: boolean } = {}): Promise<Basket & { days: number }> {
  const todayIso = parisToday();
  const last = to < todayIso ? to : addDays(todayIso, -1);
  const list: string[] = [];
  for (let d = from; d <= last; d = addDays(d, 1)) list.push(d);
  const key = (d: string) => `zelty:basket:v1:${d}`;
  const saved = await kvGetMany<Basket>(list.map(key));
  const missing = opts.cachedOnly ? [] : list.filter((d) => !saved[key(d)]);
  for (let i = 0; i < missing.length; ) {
    const start = missing[i];
    let end = start;
    while (i + 1 < missing.length && missing[i + 1] <= addDays(start, 30)) end = missing[++i];
    i++;
    const byDay = new Map<string, Json[]>();
    for (const o of await listOrders({ from: start, to: end })) { const d = String(o.created_at ?? "").slice(0, 10); byDay.set(d, [...(byDay.get(d) ?? []), o]); }
    for (let d = start; d <= end; d = addDays(d, 1)) { const b = basketOf(byDay.get(d) ?? []); saved[key(d)] = b; await kvSet(key(d), b); }
  }
  const out: Basket & { days: number } = { orders: 0, items: {}, pairs: {}, days: 0 };
  for (const d of list) {
    const b = saved[key(d)];
    if (!b || !b.orders) continue;
    out.days++; out.orders += b.orders;
    for (const [k, v] of Object.entries(b.items)) out.items[k] = (out.items[k] ?? 0) + v;
    for (const [k, v] of Object.entries(b.pairs)) out.pairs[k] = (out.pairs[k] ?? 0) + v;
  }
  return out;
}
