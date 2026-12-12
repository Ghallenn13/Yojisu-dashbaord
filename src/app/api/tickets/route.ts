import { NextResponse } from "next/server";
import { getUser } from "@/lib/session";
import { connected } from "@/lib/env";
import { findTickets } from "@/lib/connectors/zelty";
import { kvGet, kvSet } from "@/lib/store";
import { DEFAULT_COMPANY, type Company } from "@/lib/company";

export const maxDuration = 120;

/** ?date=AAAA-MM-JJ&amount=45.60 → tickets correspondants. Sans paramètre : en-tête + dernière recherche (venue du chat). */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const saved = await kvGet<Partial<Company>>("company", {});
  // Les champs laissés vides gardent les valeurs connues (SIRET, TVA…).
  const company = { ...DEFAULT_COMPANY, ...Object.fromEntries(Object.entries(saved).filter(([, v]) => v)) } as Company;
  const date = q.get("date"), amount = Number(String(q.get("amount") ?? "").replace(",", "."));
  if (!date) return NextResponse.json({ company, last: await kvGet<{ date: string; amount: number } | null>(`tickets:last:${user.id}`, null) });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(amount > 0)) return NextResponse.json({ error: "Date ou montant invalide" }, { status: 400 });
  if (!connected.zelty()) return NextResponse.json({ error: "Zelty non connecté" }, { status: 503 });
  try {
    return NextResponse.json({ company, ...(await findTickets(date, amount)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Recherche impossible" }, { status: 500 });
  }
}

/** Enregistre l'en-tête des tickets (raison sociale, SIRET, TVA…). */
export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Partial<Company>;
  const keep = Object.fromEntries(Object.keys(DEFAULT_COMPANY).map((k) => [k, String((b as Record<string, unknown>)[k] ?? "").slice(0, 200)]));
  await kvSet("company", keep);
  return NextResponse.json({ company: keep });
}
