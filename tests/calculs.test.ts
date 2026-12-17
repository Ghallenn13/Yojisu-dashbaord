// Contrôles des calculs du Hub : chaque cas a une réponse connue d'avance.
// Lancés avant chaque mise en ligne : si l'un échoue, la mise en ligne est bloquée.
import { describe, expect, it } from "vitest";
import { parisHour, summarize, sumDays, toTicket } from "@/lib/connectors/zelty";
import { computeFiche, latestPrices, type Fiche } from "@/lib/fiches";
import { salePrice, labelKey } from "@/lib/labels";
import { monthGoal } from "@/lib/goals";
import { publicHoliday, schoolHoliday } from "@/lib/forecast";
import { metricsOf } from "@/lib/predict";
import { adjustDay } from "@/lib/incidents";

// Commande Zelty telle que l'API la renvoie (montants en centimes).
const order = (o: { id: string; at: string; ttc: number; ht: number; mode?: string; seats?: number; items: Array<[string, number, number, number]>; pay?: Array<[number, number, string?]>; status?: string }) => ({
  id: o.id, created_at: o.at, status: o.status ?? "closed", mode: o.mode ?? "eat_in", seats: o.seats ?? 0,
  price: { final_amount_inc_tax: o.ttc, final_amount_exc_tax: o.ht },
  items: o.items.map(([name, ttc, rate, tva]) => ({ name, price: { original_amount_inc_tax: ttc, final_amount_inc_tax: ttc, tax: { tax_rate: rate, tax_amount: tva } }, modifiers: [] })),
  transactions: (o.pay ?? [[o.ttc, 19862]]).map(([price, m, name]) => ({ price, id_transaction_method: m, ...(name ? { method: name } : {}) })),
});

describe("Ventes d'une journée (Zelty → Hub)", () => {
  const day = summarize([
    order({ id: "1", at: "2026-12-11T22:06:40+01:00", ttc: 5680, ht: 5384, mode: "takeaway", items: [["Unagi", 2840, 550, 148], ["Unagi", 2840, 550, 148]] }),
    order({ id: "2", at: "2026-12-11T12:30:00+01:00", ttc: 3600, ht: 3200, seats: 2, items: [["Shôyu ramen", 1600, 1000, 145], ["Shôyu ramen", 1600, 1000, 145], ["Kirin pression", 400, 2000, 67]], pay: [[2000, 19862], [1600, 19861]] }),
    order({ id: "3", at: "2026-12-11T13:00:00+01:00", ttc: 9999, ht: 9000, status: "cancelled", items: [["Gyoza", 9999, 1000, 909]] }),
  ])["2026-12-11"];

  it("additionne le CA TTC et ignore les tickets annulés", () => {
    expect(day.ca).toBe(92.8);
    expect(day.orders).toBe(2);
    expect(day.covers).toBe(2);
  });
  it("sépare la TVA par taux, comme sur le Z", () => {
    expect(day.taxes["5.5"]).toEqual([53.84, 2.96]);
    expect(day.taxes["10"]).toEqual([29.1, 2.9]);
    expect(day.taxes["20"]).toEqual([3.33, 0.67]);
    expect(day.caHT).toBe(85.84);
  });
  it("range les moyens de paiement et les modes de vente", () => {
    expect(day.payments["#19862"]).toBe(76.8);
    expect(day.payments["#19861"]).toBe(16);
    expect(day.modes.takeaway).toEqual([1, 56.8, 0]);
    expect(day.modes.eat_in).toEqual([1, 36, 2]);
  });
  it("compte les articles en quantité et en CA", () => {
    expect(day.items["Unagi"]).toEqual([2, 56.8]);
    expect(day.items["Shôyu ramen"]).toEqual([2, 32]);
    expect(day.hoursCovers[12]).toBe(2);
  });
  it("ramène la TVA au montant payé quand il y a une remise sur le ticket", () => {
    const d = summarize([order({ id: "4", at: "2026-12-12T12:00:00+01:00", ttc: 1800, ht: 1636, items: [["Plat", 2000, 1000, 182]] })])["2026-12-12"];
    expect(d.taxes["10"][1]).toBeCloseTo(1.64, 2);
  });
  it("additionne plusieurs journées sans rien perdre", () => {
    const total = sumDays([{ s: day }, { s: day }]);
    expect(total.ca).toBeCloseTo(185.6, 2);
    expect(total.items["Unagi"]).toEqual([4, 113.6]);
  });
});

describe("Duplicata de ticket", () => {
  it("donne une TVA qui retombe sur le total payé", () => {
    const t = toTicket(order({ id: "609720259", at: "2026-12-11T22:06:40+01:00", ttc: 5680, ht: 5384, items: [["Unagi", 2840, 550, 148], ["Unagi", 2840, 550, 148]], pay: [[5680, 19862, "CB"]] }), {});
    expect(t.ttc).toBe(56.8);
    expect(t.lines).toEqual([expect.objectContaining({ name: "Unagi", qty: 2, total: 56.8 })]);
    expect(t.taxes).toEqual([{ rate: 5.5, base: 53.84, tva: 2.96, ttc: 56.8 }]);
    expect(t.payments).toEqual([{ method: "CB", amount: 56.8 }]);
  });
});

describe("Objectif du mois (N-1) et congés", () => {
  const rest = [{ day: "2026-12-16", value: 12000 }, { day: "2026-12-20", value: 15000 }, { day: "2026-12-23", value: 14000 }];
  const closed = (d: string) => d >= "2026-12-20" && d <= "2027-01-04";
  it("ne compte pas les jours fermés dans l'objectif ni la projection", () => {
    const g = monthGoal(100000, rest, closed, 95000, true);
    expect(g.goal).toBe(112000);
    expect(g.closedDays).toBe(2);
    expect(g.projection).toBe(Math.round(95000 + 12000 * 0.95));
    expect(g.pace).toBeCloseTo(100000 / 112000, 6);
  });
  it("garde le mois N-1 tel quel quand le mois est fini", () => {
    expect(monthGoal(250000, [], () => false, 255000, false)).toMatchObject({ goal: 250000, projection: undefined });
  });
});

describe("Fiches techniques", () => {
  const prices = latestPrices([
    { date: "2026-11-02", supplier: "JFC", product: "NOUILLES RAMEN", unit: "kg", unitPrice: 3.75 },
    { date: "2026-12-09", supplier: "JFC", product: "NOUILLES RAMEN", unit: "kg", unitPrice: 4.2 },
    { date: "2026-12-07", supplier: "Foodex", product: "YAKINORI 100F", unit: "paquet", unitPrice: 19.9 },
  ]);
  const fiche: Fiche = {
    dish: "Shôyu ramen", portions: 1, takeawayCost: 0.45, tvaIn: 10, tvaOut: 5.5, updatedAt: "",
    lines: [
      { name: "Nouilles", qty: 140, unit: "g", baseUnit: "kg", product: "JFC|NOUILLES RAMEN", packSize: 1 },
      { name: "Nori", qty: 1, unit: "pièce", baseUnit: "pièce", product: "Foodex|YAKINORI 100F", packSize: 100 },
      { name: "Bouillon", qty: 400, unit: "ml", baseUnit: "L", manualPrice: 1.1 },
    ],
  };
  const c = computeFiche(fiche, prices, 16);
  it("calcule le coût matière depuis les factures et les prix maison", () => {
    expect(c.cost).toBe(1.23); // 0,588 + 0,199 + 0,44
    expect(c.costOut).toBe(1.68);
    expect(c.missing).toEqual([]);
  });
  it("calcule ratio et marge sur le prix HT", () => {
    expect(c.htIn).toBe(14.55);
    expect(c.ratioIn).toBeCloseTo(1.227 / 14.545, 3);
    expect(c.marginIn).toBe(13.32);
  });
  it("chiffre l'effet d'une hausse de prix par portion", () => {
    expect(c.hikes).toEqual([{ name: "Nouilles", from: 3.75, to: 4.2, extra: 0.06 }]);
  });
  it("signale un ingrédient sans prix", () => {
    const m = computeFiche({ ...fiche, lines: [...fiche.lines, { name: "Chashu", qty: 60, unit: "g", baseUnit: "kg" }] }, prices, 16);
    expect(m.missing).toEqual(["Chashu"]);
  });
});

describe("Étiquettes boutique", () => {
  it("applique ×2,3 + TVA (alcool ×1,7), arrondi au dixième", () => {
    expect(salePrice({ ht: 2.1, type: "epicerie", tva: 5.5 })).toBe(5.1);
    expect(salePrice({ ht: 6.1, type: "alcool", tva: 20 })).toBe(12.4);
    expect(salePrice({ ht: 10, type: "vaisselle", tva: 20 })).toBe(27.6);
  });
  it("reconnaît la même étiquette malgré accents et majuscules", () => {
    const a = { nom: "CURRY", sous1: "en bloc moyen", sous2: "", marque: "HANABI", contenance: 0.2 };
    expect(labelKey(a)).toBe(labelKey({ ...a, nom: "Curry", sous1: "En Bloc Moyen" }));
  });
});

describe("Calendrier des prévisions", () => {
  it("connaît les fériés mobiles et les vacances zone B", () => {
    expect(publicHoliday("2027-03-29")).toBe("Lundi de Pâques");
    expect(publicHoliday("2027-05-06")).toBe("Ascension");
    expect(publicHoliday("2026-12-25")).toBe("Noël");
    expect(schoolHoliday("2026-12-21")).toBe("vacances de Noël");
    expect(schoolHoliday("2027-01-04")).toBeNull();
  });
  it("calcule les chiffres d'une journée pour les prévisions", () => {
    const d = summarize([order({ id: "1", at: "2026-12-11T12:00:00+01:00", ttc: 3000, ht: 2727, mode: "takeaway", items: [["Plat", 3000, 1000, 273]] })])["2026-12-11"];
    const m = metricsOf(d, {});
    expect(m.ca).toBe(30);
    expect(m.takeaway).toBe(30);
    expect(m.avg).toBe(30);
  });
});

describe("Heure de Paris", () => {
  it("donne un nombre de 0 à 23, hiver comme été", () => {
    expect(parisHour(new Date("2026-12-15T17:07:00Z"))).toBe(18);
    expect(parisHour(new Date("2026-07-15T17:07:00Z"))).toBe(19);
    expect(parisHour(new Date("2026-12-15T23:30:00Z"))).toBe(0);
  });
});

describe("Duplicata en PDF", () => {
  it("produit un PDF au format ticket et un nom de fichier lisible", async () => {
    const { ticketPdf, ticketFileName } = await import("@/lib/ticketPdf");
    const { DEFAULT_COMPANY } = await import("@/lib/company");
    const t = toTicket(order({ id: "9", at: "2026-12-11T22:06:40+01:00", ttc: 5680, ht: 5384, items: [["Unagi", 2840, 550, 148], ["Unagi", 2840, 550, 148]], pay: [[5680, 19862, "CB"]] }), {});
    const pdf = await ticketPdf(t, DEFAULT_COMPANY, { detailed: false, label: "Prestation de restauration", customer: "" });
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe("%PDF-");
    expect(ticketFileName(t, false)).toBe("Ticket 9 du 11-12-2026 sans détail.pdf");
  });
});

describe("Incidents", () => {
  const day = summarize([order({ id: "1", at: "2026-12-15T12:10:00+01:00", ttc: 3400, ht: 3091, seats: 2, items: [["Torikatsudon", 1700, 1000, 155], ["Torikatsudon", 1700, 1000, 155]] })])["2026-12-15"];
  it("garde le réel et ajoute l'incidence d'un plat indisponible", () => {
    const d = adjustDay(day, { covers: 0, ca: 238, items: { "Yakiniku-don": 14 } }, "midi");
    expect(d.items["Torikatsudon"]).toEqual([2, 34]);
    expect(d.items["Yakiniku-don"]).toEqual([14, 238]);
    expect(d.ca).toBe(272);
    expect(day.ca).toBe(34); // la journée réelle n'est pas modifiée
  });
  it("ajoute les couverts perdus au service touché", () => {
    const d = adjustDay(day, { covers: 30, ca: 500, items: {} }, "soir");
    expect(d.covers).toBe(32);
    expect(d.hoursCovers[20]).toBe(30);
    expect(d.hoursCovers[12]).toBe(2);
  });
});

describe("Labo", async () => {
  const { basketOf } = await import("@/lib/connectors/zelty");
  const { rankPairs, classifyMenu, simulate, decide } = await import("@/lib/labo");
  it("compte les plats commandés ensemble, une fois par ticket", () => {
    const b = basketOf([
      order({ id: "1", at: "2026-12-11T12:00:00+01:00", ttc: 0, ht: 0, items: [["Ramen", 1600, 1000, 145], ["Gyoza", 700, 1000, 64], ["Gyoza", 700, 1000, 64]] }),
      order({ id: "2", at: "2026-12-11T12:00:00+01:00", ttc: 0, ht: 0, items: [["Ramen", 1600, 1000, 145], ["Gyoza", 700, 1000, 64]] }),
      order({ id: "3", at: "2026-12-11T12:00:00+01:00", ttc: 0, ht: 0, items: [["Ramen", 1600, 1000, 145]] }),
      order({ id: "4", at: "2026-12-11T12:00:00+01:00", ttc: 0, ht: 0, items: [["Chirashi", 1700, 1000, 155]] }),
    ]);
    expect(b.orders).toBe(4);
    expect(b.items).toEqual({ Ramen: 3, Gyoza: 2, Chirashi: 1 });
    const [p] = rankPairs(b, 1);
    expect(p).toMatchObject({ a: "Gyoza", b: "Ramen", together: 2, confAB: 1 });
    expect(p.confBA).toBeCloseTo(2 / 3, 5);
    expect(p.lift).toBeCloseTo((2 * 4) / (2 * 3), 5);
  });
  it("classe la carte en stars, chevaux de trait, énigmes et poids morts", () => {
    const r = classifyMenu([
      { dish: "Star", category: "plats", qty: 400, price: 16, margin: 12, ratio: 0.2 },
      { dish: "Cheval", category: "plats", qty: 300, price: 13, margin: 7, ratio: 0.35 },
      { dish: "Enigme", category: "plats", qty: 40, price: 22, margin: 15, ratio: 0.2 },
      { dish: "Mort", category: "plats", qty: 30, price: 12, margin: 6, ratio: 0.4 },
      { dish: "Sans fiche", category: "plats", qty: 200, price: 15, margin: null, ratio: null },
    ]);
    const cls = Object.fromEntries(r.rows.map((x) => [x.dish, x.cls]));
    expect(cls).toEqual({ Star: "star", Cheval: "cheval", Enigme: "enigme", Mort: "poids-mort", "Sans fiche": "a-chiffrer" });
    expect(r.popularityLine).toBeCloseTo(0.14, 5);
  });
  it("simule une hausse de prix et un retrait de la carte", () => {
    const stat = { dish: "Ramen", category: "plats" as const, qty: 300, ca: 4800, avgPrice: 16, takeawayShare: 0 };
    const up = simulate(stat, 2.58, 10, [], { dish: "Ramen", newPrice: 16.5, elasticity: -0.8 });
    expect(up.before.qty).toBe(70);
    expect(up.after.qty).toBeCloseTo(70 * Math.pow(16.5 / 16, -0.8), 6);
    expect(up.delta.margin).toBeGreaterThan(0);
    const out = simulate(stat, 2.58, 10, [{ qty: 100, price: 15, margin: 10 }], { dish: "Ramen", remove: true, substitution: 0.5 });
    expect(out.after.ca).toBeCloseTo(35 * 15, 6);
    expect(out.delta.ca).toBeCloseTo(35 * 15 - 70 * 16, 2);
  });
  it("ne conclut pas avant 7 jours et distingue un vrai effet du bruit", () => {
    expect(decide(0.3, 0, 0.1, 5).level).toBe("insuffisant");
    expect(decide(0.02, 0, 0.12, 14).level).toBe("pas-net");
    expect(decide(0.15, 0, 0.12, 21).level).toBe("fort");
    expect(decide(0.08, 0, 0.12, 10).level).toBe("probable");
  });
});

describe("Signaux faibles et journal", async () => {
  const { detectSignals } = await import("@/lib/signals");
  const { journalText } = await import("@/lib/journal");
  const mkDay = (date: string, covers: number, gyoza: number) => ({ date, s: summarize([order({ id: date, at: `${date}T12:00:00+01:00`, ttc: covers * 1000, ht: covers * 900, seats: covers, items: [["Ramen", covers * 1000 - gyoza * 100, 1000, 0], ...Array.from({ length: gyoza }, () => ["Gyoza", 100, 1000, 0] as [string, number, number, number])] })])[date] });
  const days = (from: string, n: number, covers: number, gyoza: number) => Array.from({ length: n }, (_, i) => { const d = new Date(from + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + i); return mkDay(d.toISOString().slice(0, 10), covers, gyoza); });
  it("repère un plat qui décroche depuis 3 semaines", () => {
    const s = detectSignals(days("2026-11-26", 21, 100, 20), days("2026-10-15", 42, 100, 30));
    expect(s.map((x) => x.id)).toContain("plat:Gyoza:down");
    expect(s.find((x) => x.id === "plat:Gyoza:down")!.text).toMatch(/Gyoza baisse/);
  });
  it("ne signale rien quand rien ne change", () => {
    expect(detectSignals(days("2026-11-26", 21, 100, 30), days("2026-10-15", 42, 100, 30)).filter((x) => x.id.startsWith("plat:"))).toEqual([]);
  });
  it("écrit une page de journal lisible", () => {
    const t = journalText({ date: "2026-12-15", open: true, ca: 11240, covers: 312, orders: 300, avg: 37.5, midi: { covers: 205, ca: 7000 }, soir: { covers: 107, ca: 4240 }, takeawayShare: 0.2, n1: { ca: 12000, covers: 330 }, pred: 318, weather: { label: "pluie", tmax: 12, tmin: 6, rainMm: 4 }, school: undefined, holiday: undefined, closure: undefined, incidents: ["midi : pas de gaz (−12 Yakiniku-don)"], notes: [], top: [{ dish: "Gyoza", qty: 80 }], up: [], down: [], signals: [] });
    expect(t).toMatch(/^Mardi 15 décembre 2026\. CA 11\s240\s€ \(-6\s% vs N-1\)/);
    expect(t).toContain("Incident : midi : pas de gaz");
    expect(t).toContain("pluie, 6–12°, 4 mm");
  });
});
