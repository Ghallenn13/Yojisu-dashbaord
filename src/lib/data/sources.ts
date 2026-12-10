// Sources de données des blocs. Côté serveur uniquement.
// Une source renvoie toujours l'un des formats ci-dessous ; si un service
// n'est pas encore connecté, elle renvoie "empty" avec la raison (jamais de faux chiffres).
import { connected } from "../env";
import { getOrders, type Order } from "../connectors/zelty";
import { getForecast } from "../connectors/weather";
import { readInvoiceLines, readInvoiceTotals } from "../connectors/google";
import { kvGet } from "../store";

export type DataResult =
  | { kind: "kpi"; value: number; unit: string; hint?: string }
  | { kind: "series"; points: Array<{ label: string; value: number; compare?: number }>; unit: string }
  | { kind: "list"; items: Array<{ label: string; value?: string; tone?: "bad" | "warn" | "good" }> }
  | { kind: "empty"; reason: string };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const monthStart = () => { const d = new Date(); d.setDate(1); return d; };
const DAY = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];

async function orders(from: Date, to: Date): Promise<Order[]> {
  return getOrders(iso(from), iso(to));
}

function kpis(list: Order[]) {
  const ca = list.reduce((s, o) => s + o.total, 0);
  const covers = list.reduce((s, o) => s + o.covers, 0);
  return { ca, covers, avg: covers ? ca / covers : list.length ? ca / list.length : 0 };
}

function byDay(list: Order[], from: Date, days: number) {
  const map = new Map<string, number>();
  list.forEach((o) => map.set(iso(o.date), (map.get(iso(o.date)) ?? 0) + o.total));
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(from); d.setDate(d.getDate() + i);
    return { label: `${DAY[d.getDay()]} ${d.getDate()}`, value: Math.round(map.get(iso(d)) ?? 0) };
  });
}

/** Requête libre utilisée par les blocs créés par la conversation : sales.query?from=&to=&group=day|month&item= */
async function salesQuery(params: URLSearchParams): Promise<DataResult> {
  const from = new Date(params.get("from") ?? iso(daysAgo(30)));
  const to = new Date(params.get("to") ?? iso(new Date()));
  const group = params.get("group") ?? "day";
  const item = (params.get("item") ?? "").toLowerCase();
  const list = await orders(from, to);
  const map = new Map<string, number>();
  for (const o of list) {
    const key = group === "month" ? iso(o.date).slice(0, 7) : iso(o.date);
    const v = item ? o.items.filter((it) => it.name.toLowerCase().includes(item)).reduce((s, it) => s + it.qty, 0) : o.total;
    map.set(key, (map.get(key) ?? 0) + v);
  }
  const points = [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value: Math.round(value) }));
  return { kind: "series", points, unit: item ? "ventes" : "€" };
}

export async function getSource(source: string): Promise<DataResult> {
  const [key, query] = source.split("?");
  try {
    if (key.startsWith("sales.")) {
      if (!connected.zelty()) return { kind: "empty", reason: "Zelty pas encore connecté" };
      if (key === "sales.query") return salesQuery(new URLSearchParams(query));
      if (key.startsWith("sales.today.")) {
        const k = kpis(await orders(new Date(), new Date()));
        const f = key.split(".")[2];
        return f === "covers" ? { kind: "kpi", value: k.covers, unit: "" } : { kind: "kpi", value: Math.round(f === "ca" ? k.ca : k.avg), unit: "€" };
      }
      if (key.startsWith("sales.month.")) {
        const k = kpis(await orders(monthStart(), new Date()));
        const f = key.split(".")[2];
        return f === "covers" ? { kind: "kpi", value: k.covers, unit: "" } : { kind: "kpi", value: Math.round(f === "ca" ? k.ca : k.avg), unit: "€" };
      }
      if (key === "sales.daily7" || key === "sales.daily30") {
        const n = key === "sales.daily7" ? 7 : 30;
        const from = daysAgo(n - 1);
        return { kind: "series", points: byDay(await orders(from, new Date()), from, n), unit: "€" };
      }
      if (key === "sales.hourly") {
        const list = await orders(new Date(), new Date());
        const hours = Array.from({ length: 13 }, (_, i) => i + 10);
        return { kind: "series", unit: "commandes", points: hours.map((h) => ({ label: `${h}h`, value: list.filter((o) => o.date.getHours() === h).length })) };
      }
      if (key === "sales.top30") {
        const list = await orders(daysAgo(29), new Date());
        const map = new Map<string, number>();
        list.forEach((o) => o.items.forEach((it) => map.set(it.name, (map.get(it.name) ?? 0) + it.total)));
        return { kind: "list", items: [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, v]) => ({ label, value: `${Math.round(v)} €` })) };
      }
    }
    if (key === "weather.forecast") {
      const days = await getForecast(7);
      return { kind: "list", items: days.map((d) => ({ label: new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }), value: `${d.label} · ${d.tmax}° · pluie ${d.rain}%`, tone: d.rain >= 60 ? "warn" : undefined })) };
    }
    if (key.startsWith("purchases.")) {
      if (!connected.sheet()) return { kind: "empty", reason: "Feuille des factures pas encore connectée" };
      if (key === "purchases.bySupplier") {
        const since = iso(daysAgo(90));
        const map = new Map<string, number>();
        (await readInvoiceTotals()).filter((t) => t.date >= since).forEach((t) => map.set(t.supplier, (map.get(t.supplier) ?? 0) + t.amountTTC));
        const points = [...map.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value: Math.round(value) }));
        return points.length ? { kind: "series", unit: "€ TTC", points } : { kind: "empty", reason: "Aucune facture sur les 3 derniers mois" };
      }
      const lines = await readInvoiceLines();
      if (key === "purchases.priceChanges") {
        const last = new Map<string, { prev?: number; cur: number }>();
        [...lines].sort((a, b) => a.date.localeCompare(b.date)).forEach((l) => {
          const k = `${l.product} · ${l.supplier}`;
          const p = last.get(k);
          last.set(k, { prev: p?.cur, cur: l.unitPrice });
        });
        const items = [...last.entries()]
          .filter(([, v]) => v.prev && v.prev !== v.cur)
          .map(([label, v]) => { const pct = ((v.cur - (v.prev as number)) / (v.prev as number)) * 100; return { label, pct }; })
          .filter((x) => Math.abs(x.pct) >= 5)
          .sort((a, b) => b.pct - a.pct)
          .map((x) => ({ label: x.label, value: `${x.pct > 0 ? "+" : ""}${x.pct.toFixed(1)} %`, tone: (x.pct > 0 ? "bad" : "good") as "bad" | "good" }));
        return items.length ? { kind: "list", items } : { kind: "empty", reason: "Aucune variation de plus de 5 %" };
      }
    }
    if (key === "contracts.upcoming") {
      const list = await kvGet<Array<{ name: string; end: string; status: string }>>("contracts", []);
      if (!list.length) return { kind: "empty", reason: "Aucun contrat enregistré" };
      return { kind: "list", items: [...list].sort((a, b) => a.end.localeCompare(b.end)).slice(0, 6).map((c) => ({ label: c.name, value: c.end, tone: c.status === "à résilier" ? "warn" : undefined })) };
    }
    if (key === "calendar.next") {
      const notes = await kvGet<Array<{ date: string; text: string; author: string }>>("notes:calendar", []);
      const today = iso(new Date());
      const next = notes.filter((n) => n.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6);
      return next.length ? { kind: "list", items: next.map((n) => ({ label: n.text, value: `${n.date} · ${n.author}` })) } : { kind: "empty", reason: "Aucune note à venir" };
    }
    return { kind: "empty", reason: `Source inconnue : ${key}` };
  } catch (e) {
    return { kind: "empty", reason: e instanceof Error ? e.message : "Erreur de chargement" };
  }
}

/** Liste lisible des sources, donnée au chat pour qu'il sache quoi brancher. */
export const SOURCE_CATALOG = `
sales.today.ca | sales.today.covers | sales.today.avg : chiffres du jour (kpi)
sales.month.ca | sales.month.covers | sales.month.avg : chiffres du mois (kpi)
sales.daily7 | sales.daily30 : CA par jour (series)
sales.hourly : commandes par heure aujourd'hui (series)
sales.top30 : top ventes 30 jours (list)
sales.query?from=AAAA-MM-JJ&to=AAAA-MM-JJ&group=day|month&item=mot : ventes libres ; avec item = quantités vendues des articles contenant ce mot (series)
weather.forecast : météo 7 jours (list)
purchases.bySupplier : dépenses TTC par fournisseur sur 3 mois, d'après l'échéancier (series)
purchases.priceChanges : hausses/baisses de prix d'achat (list)
contracts.upcoming : prochaines échéances de contrats (list)
calendar.next : prochaines notes du calendrier (list)
`.trim();
