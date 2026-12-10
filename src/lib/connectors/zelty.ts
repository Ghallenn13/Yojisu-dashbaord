// Client Zelty (caisse). Côté serveur uniquement.
// ⚠️ À valider avec la vraie clé : noms de champs exacts des commandes.
// Les fonctions "pick*" acceptent plusieurs noms possibles pour rester robustes.
import { env } from "../env";

type Json = Record<string, unknown>;

async function zeltyGet(path: string, params: Record<string, string> = {}): Promise<Json> {
  const url = new URL(env.zeltyBase.replace(/\/$/, "") + path);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${env.zeltyKey}`, Accept: "application/json" },
    next: { revalidate: 300 },
  });
  if (!res.ok) throw new Error(`Zelty ${res.status} sur ${path}`);
  return (await res.json()) as Json;
}

export type Order = { date: Date; total: number; covers: number; items: Array<{ name: string; qty: number; total: number }> };

const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" ? Number(v) || 0 : 0);

function pickAmount(o: Json): number {
  const price = (o.price as Json) ?? {};
  const raw = num(price.final_amount_inc_tax ?? price.final_amount ?? o.total_inc_tax ?? o.total ?? o.amount);
  // Zelty exprime les montants en centimes.
  return raw / 100;
}

function toOrder(o: Json): Order {
  const items = ((o.items ?? o.contents ?? []) as Json[]).map((it) => ({
    name: String(it.name ?? it.label ?? "?"),
    qty: num(it.quantity ?? 1) || 1,
    total: num((it.price as Json)?.final_amount_inc_tax ?? it.total ?? it.price) / 100,
  }));
  return {
    date: new Date(String(o.created_at ?? o.date ?? o.opened_at)),
    total: pickAmount(o),
    covers: num(o.covers ?? o.nb_covers ?? o.guests ?? 0),
    items,
  };
}

/** Commandes entre deux dates (incluses), format AAAA-MM-JJ. */
export async function getOrders(from: string, to: string): Promise<Order[]> {
  const out: Order[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page++) {
    const data = await zeltyGet("/orders", { from, to, limit: "200", offset: String(offset) });
    const list = (data.orders ?? data.data ?? []) as Json[];
    out.push(...list.map(toOrder));
    if (list.length < 200) break;
    offset += 200;
  }
  return out;
}
