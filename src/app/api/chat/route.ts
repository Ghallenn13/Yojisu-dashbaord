import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import { claude } from "@/lib/claude";
import { env, connected } from "@/lib/env";
import { getUser } from "@/lib/session";
import { canSee } from "@/lib/auth";
import { MODULES } from "@/lib/modules";
import { getSource, SOURCE_CATALOG } from "@/lib/data/sources";
import { kvGet, kvSet } from "@/lib/store";
import { findTickets } from "@/lib/connectors/zelty";
import { listClosures, saveClosures } from "@/lib/closures";
import type { Block } from "@/lib/blocks";
import { labelsFromInvoice, searchLabels, type Label } from "@/lib/labels";

export const maxDuration = 300;

type ChatMsg = { role: "user" | "assistant"; content: string };
export type ChatAction =
  | { type: "navigate"; page: string }
  | { type: "add_block"; page: string; block: Omit<Block, "id" | "layout"> & { w?: number; h?: number } }
  | { type: "update_block"; page: string; id: string; patch: Partial<Block> }
  | { type: "remove_block"; page: string; id: string }
  | { type: "refresh"; target: "calendar" | "studio" | "labels" | "tickets" | "closures" | "incidents" };

const TOOLS: Anthropic.Tool[] = [
  {
    name: "navigate",
    description: "Change l'onglet affiché. À utiliser AVANT de répondre quand la demande concerne clairement un autre module que la page actuelle.",
    input_schema: { type: "object", properties: { page: { type: "string", description: "id du module" } }, required: ["page"] },
  },
  {
    name: "query_data",
    description: "Lit une source de données pour répondre avec des chiffres réels. Ne jamais inventer de chiffres.",
    input_schema: { type: "object", properties: { source: { type: "string" } }, required: ["source"] },
  },
  {
    name: "add_block",
    description: "Ajoute un bloc sur une page. Pour un graphique, type=chart et chart=bars|line|area|donut. Pour un chiffre, type=kpi. Pour une liste, type=list. Pour un mémo, type=note avec text.",
    input_schema: {
      type: "object",
      properties: {
        page: { type: "string" }, type: { type: "string", enum: ["kpi", "chart", "list", "note", "shortcut", "accounting"], description: "accounting = bloc d'export comptable mensuel (Excel), sans source ; les sources qui renvoient un tableau (table) ou une carte de chaleur (heatmap) se mettent dans un bloc list" },
        title: { type: "string" }, source: { type: "string" }, chart: { type: "string", enum: ["bars", "line", "area", "donut"] },
        text: { type: "string" }, href: { type: "string" }, w: { type: "number", description: "largeur sur 12 colonnes" }, h: { type: "number" },
        period: { type: "number", enum: [1, 7, 30], description: "période fixe en jours (sources sales.top*, sales.top30, sales.categories) : 1 = jour, 7 = semaine, 30 = mois" },
        period_picker: { type: "boolean", description: "true UNIQUEMENT si l'utilisateur demande explicitement un sélecteur 1 j / 7 j / 30 j sur le bloc" },
      },
      required: ["page", "type", "title"],
    },
  },
  {
    name: "update_block",
    description: "Modifie un bloc existant (titre, type de graphique, source, taille via w/h).",
    input_schema: {
      type: "object",
      properties: { page: { type: "string" }, id: { type: "string" }, title: { type: "string" }, chart: { type: "string", enum: ["bars", "line", "area", "donut"] }, source: { type: "string" }, w: { type: "number" }, h: { type: "number" }, period: { type: "number", enum: [1, 7, 30] }, period_picker: { type: "boolean" } },
      required: ["page", "id"],
    },
  },
  {
    name: "remove_block",
    description: "Supprime un bloc d'une page.",
    input_schema: { type: "object", properties: { page: { type: "string" }, id: { type: "string" } }, required: ["page", "id"] },
  },
  {
    name: "add_calendar_note",
    description: "Ajoute une note au calendrier partagé.",
    input_schema: { type: "object", properties: { date: { type: "string", description: "AAAA-MM-JJ" }, text: { type: "string" }, visibility: { type: "string", enum: ["tous", "direction", "moi"] }, category: { type: "string", enum: ["reunion", "evenement", "urgent", "verifier"], description: "facultatif : réunion, évènement, urgent, à vérifier" } }, required: ["date", "text"] },
  },
  {
    name: "make_labels",
    description: "Prépare les étiquettes boutique à partir d'une facture fournisseur déjà traitée (historique des prix du Drive) : la plus récente du fournisseur, ou un numéro de facture précis. Affiche ensuite le tableau dans l'onglet boutique.",
    input_schema: { type: "object", properties: { supplier: { type: "string", description: "fournisseur, ex. JFC" }, invoice: { type: "string", description: "numéro de facture, si précisé" } }, required: ["supplier"] },
  },
  {
    name: "journal_lookup",
    description: "Lit le journal de bord (une page par jour sur 2 ans : CA, couverts, N-1, prévu, météo, vacances, incidents, notes, signaux, et la note de Raphaël). Pour « comment s'est passée la Saint-Valentin l'an dernier », « quels jours a-t-il plu en novembre », « que s'est-il passé le 3 mars ». Donne une période, et/ou des mots à chercher.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "AAAA-MM-JJ" }, to: { type: "string", description: "AAAA-MM-JJ" }, query: { type: "string", description: "mots à chercher (facultatif)" } } },
  },
  {
    name: "start_experiment",
    description: "Lance une expérience dans le carnet d'expériences (changement de prix, nouveau plat, formule, promo, communication). Le Hub mesure son effet contre ce qui se serait passé sans le changement et rend un verdict chaque lundi.",
    input_schema: { type: "object", properties: { title: { type: "string" }, kind: { type: "string", enum: ["prix", "plat", "formule", "promo", "communication", "autre"] }, start: { type: "string", description: "AAAA-MM-JJ" }, end: { type: "string" }, dishes: { type: "array", items: { type: "string" } }, note: { type: "string" } }, required: ["title", "start"] },
  },
  {
    name: "experiment_verdict",
    description: "Donne maintenant le verdict d'une expérience du carnet (par son titre). Dit clairement s'il n'y a pas encore assez de données pour conclure.",
    input_schema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  },
  {
    name: "add_incident",
    description: "Note un incident qui a perturbé un service (pas de gaz, panne, rupture de produit, coupure, équipe réduite…). Les chiffres réels sont gardés ; le Hub estime l'incidence et en tient compte dans les prévisions. « hier midi pas de gaz, pas de yakiniku don » = service midi d'hier, plats indisponibles [yakiniku don]. Sans plat cité, c'est tout le service qui est touché.",
    input_schema: { type: "object", properties: { date: { type: "string", description: "AAAA-MM-JJ" }, service: { type: "string", enum: ["midi", "soir", "jour"] }, type: { type: "string", enum: ["panne", "rupture", "equipe", "meteo", "exterieur", "autre"] }, text: { type: "string", description: "ce qui s'est passé, court" }, dishes: { type: "array", items: { type: "string" }, description: "plats indisponibles, dans les mots de l'utilisateur" }, lost_covers: { type: "number" }, lost_ca: { type: "number" } }, required: ["date", "service", "text"] },
  },
  {
    name: "labels_from_library",
    description: "Refait des étiquettes déjà faites, en les retrouvant par leur nom dans la bibliothèque (ex. « fais-moi l'étiquette pour le curry en bloc moyen hanabi »). Une recherche par produit. Si plusieurs étiquettes correspondent, demande laquelle. Le tableau s'affiche dans l'onglet boutique.",
    input_schema: { type: "object", properties: { products: { type: "array", items: { type: "string" }, description: "un produit par élément, dans les mots de l'utilisateur" }, quantity: { type: "number", description: "nombre d'exemplaires de chaque étiquette, 1 par défaut" } }, required: ["products"] },
  },
  {
    name: "set_closure",
    description: "Enregistre (ou retire) une fermeture exceptionnelle ou des congés du restaurant, dates incluses. Les projections du mois, objectifs et prévisions en tiennent compte. « on ferme le 19 au soir » = premier jour fermé le 20.",
    input_schema: { type: "object", properties: { from: { type: "string", description: "premier jour fermé AAAA-MM-JJ" }, to: { type: "string", description: "dernier jour fermé AAAA-MM-JJ" }, label: { type: "string" }, remove: { type: "boolean", description: "true pour supprimer la fermeture qui couvre ces dates" } }, required: ["from"] },
  },
  {
    name: "find_ticket",
    description: "Retrouve le ticket d'un client dans Zelty à partir de la date et du montant TTC, et l'affiche dans l'onglet tickets où l'utilisateur choisit « Ticket détaillé » ou « Sans détail » (duplicata imprimable ou PDF).",
    input_schema: { type: "object", properties: { date: { type: "string", description: "AAAA-MM-JJ" }, amount: { type: "number", description: "montant TTC en euros, ex. 56.8" } }, required: ["date", "amount"] },
  },
  {
    name: "add_studio_preset",
    description: "Crée un nouveau fond ou une nouvelle retouche dans le Studio photo ; il devient un bouton permanent.",
    input_schema: { type: "object", properties: { kind: { type: "string", enum: ["fond", "retouche"] }, label: { type: "string" }, instruction: { type: "string", description: "consigne précise appliquée à chaque photo" } }, required: ["kind", "label", "instruction"] },
  },
];

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!connected.claude()) return NextResponse.json({ reply: "La clé API Claude n'est pas encore configurée (ANTHROPIC_API_KEY).", actions: [] });

  const { page, messages, blocks } = (await req.json()) as { page: string; messages: ChatMsg[]; blocks: Block[] };
  const visible = MODULES.filter((m) => canSee(user.role, m.id));
  const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const system = `Tu es l'assistant du Yojis'u Hub, le tableau de bord interne du restaurant Yojis'u (Aix-en-Provence, ouvert du mardi au samedi).
Tu parles à ${user.id} (rôle : ${user.role}). Nous sommes le ${today}. Réponds en français, court et concret, en texte simple : pas de markdown (ni astérisques, ni titres) ; des tirets en début de ligne suffisent pour une liste.

Page actuelle : ${page}.
Modules disponibles (id : sujets) :
${visible.map((m) => `- ${m.id} : ${m.topics}`).join("\n")}

Règles :
1. Adapte ta réponse à la page actuelle.
2. Si la demande porte clairement sur un autre module, appelle d'abord navigate vers ce module, puis continue la discussion (les blocs ajoutés vont sur la nouvelle page).
3. Chiffres : uniquement via query_data ; ne déduis jamais un chiffre d'un autre (les commandes à emporter n'ont pas de couverts, par exemple) : cherche la source qui le donne. Si une source répond "empty", dis-le simplement, n'invente rien.
3 ter. Un chiffre faux n'a aucun intérêt. Chaque chiffre que tu donnes précise sa période exacte (dates) et d'où il vient (caisse Zelty, factures, prévision). Si le résultat d'une source contient "warning", tu le dis clairement avant le chiffre (ex. « attention : la journée du 14/12 n'est pas encore clôturée, chiffre provisoire »). Une prévision est toujours présentée comme une estimation, jamais comme un chiffre réel.
4 bis. Les blocs sont personnalisés par Raphaël : ne les ajoute, modifie ou supprime que s'il le demande explicitement.
3 bis. Analyses de ventes : tu as accès à tout l'historique Zelty, années passées comprises. Pour toute question sur des articles, des familles (whisky, saké, vaisselle…), un mode de vente (boutique / à emporter = mode=emporter), un CA ou une comparaison avec l'an dernier, utilise sales.items et sales.compare (quantités ET CA). Ne réponds jamais « impossible » sans les avoir essayées. Si une catégorie a changé de nom d'une année sur l'autre (ex. « ustensiles » regroupé dans « vaisselle »), regroupe les deux dans le même groupe ; consulte sales.tags pour les noms de catégories Zelty (#Nom). Le premier chargement d'une période ancienne peut prendre une minute : c'est normal. Donne les chiffres, l'écart en % et, en une phrase, comment tu as filtré.
4. Pour créer ou modifier l'affichage, utilise add_block / update_block / remove_block. Les blocs de la page actuelle sont listés ci-dessous avec leur id.
5. Sources disponibles :
${SOURCE_CATALOG}

Blocs de la page actuelle :
${(blocks ?? []).map((b) => `- ${b.id} | ${b.type}${b.chart ? `/${b.chart}` : ""} | ${b.title}${b.source ? ` | ${b.source}` : ""}`).join("\n") || "(aucun)"}`;

  const actions: ChatAction[] = [];
  let currentPage = page;
  const convo: Anthropic.MessageParam[] = messages.slice(-12).map((m) => ({ role: m.role, content: m.content }));

  for (let turn = 0; turn < 8; turn++) {
    const res = await claude().messages.create({ model: env.anthropicModel, max_tokens: 1500, system, tools: TOOLS, messages: convo });
    const uses = res.content.filter((c): c is Anthropic.ToolUseBlock => c.type === "tool_use");
    if (!uses.length || res.stop_reason !== "tool_use") {
      const reply = res.content.map((c) => (c.type === "text" ? c.text : "")).join("").trim();
      return NextResponse.json({ reply, actions, page: currentPage });
    }
    convo.push({ role: "assistant", content: res.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const u of uses) {
      const input = u.input as Record<string, string | number | undefined>;
      let out = "fait";
      if (u.name === "navigate") {
        const target = String(input.page);
        if (visible.some((m) => m.id === target)) { currentPage = target; actions.push({ type: "navigate", page: target }); out = `onglet ${target} affiché`; }
        else out = "module inconnu ou non autorisé";
      } else if (u.name === "query_data") {
        out = JSON.stringify(await getSource(String(input.source)));
      } else if (u.name === "add_block") {
        const { page: p, w, h, period_picker, ...rest } = input;
        const block = { ...(rest as unknown as Omit<Block, "id" | "layout">), createdBy: "chat" as const, w: Number(w) || 6, h: Number(h) || 5 };
        if (block.period) block.period = Number(block.period) as Block["period"];
        if (String(period_picker) === "true") (block as { periodPicker?: boolean }).periodPicker = true;
        actions.push({ type: "add_block", page: String(p ?? currentPage), block });
      } else if (u.name === "update_block") {
        const { page: p, id, period_picker, ...patch } = input;
        const fixed = { ...patch, ...(period_picker !== undefined ? { periodPicker: String(period_picker) === "true" } : {}) };
        actions.push({ type: "update_block", page: String(p ?? currentPage), id: String(id), patch: fixed as Partial<Block> });
      } else if (u.name === "remove_block") {
        actions.push({ type: "remove_block", page: String(input.page ?? currentPage), id: String(input.id) });
      } else if (u.name === "add_calendar_note") {
        const notes = await kvGet<Array<Record<string, string>>>("notes:calendar", []);
        const category = ["reunion", "evenement", "urgent", "verifier"].includes(String(input.category)) ? String(input.category) : undefined;
        notes.push({ id: crypto.randomUUID(), date: String(input.date), text: String(input.text), visibility: String(input.visibility ?? "tous"), author: user.id, ...(category ? { category } : {}) });
        await kvSet("notes:calendar", notes);
        actions.push({ type: "refresh", target: "calendar" });
      } else if (u.name === "make_labels") {
        try {
          const d = await labelsFromInvoice(String(input.supplier ?? ""), input.invoice ? String(input.invoice) : undefined);
          const kept = d.labels.filter((l) => l.boutique);
          if (currentPage !== "boutique" && visible.some((m) => m.id === "boutique")) { currentPage = "boutique"; actions.push({ type: "navigate", page: "boutique" }); }
          actions.push({ type: "refresh", target: "labels" });
          out = `${d.title} : ${kept.length} étiquettes prêtes sur ${d.labels.length} lignes (écartées : ${d.labels.filter((l) => !l.boutique).map((l) => l.nom).join(", ") || "aucune"}). Le tableau est affiché, l'utilisateur peut vérifier puis cliquer sur « Télécharger les étiquettes ».`;
        } catch (e) {
          out = e instanceof Error ? e.message : "échec";
        }
      } else if (u.name === "journal_lookup") {
        const { readJournal, journalNotes } = await import("@/lib/journal");
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
        const from = String(input.from || "") || new Date(Date.parse(today) - 731 * 864e5).toISOString().slice(0, 10);
        const to = String(input.to || "") || today;
        const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
        const words = norm(String(input.query ?? "")).split(/\s+/).filter(Boolean);
        const notes = await journalNotes();
        const list = (await readJournal(from, to)).filter((e) => !words.length || words.every((w) => norm(`${e.text} ${notes[e.date] ?? ""}`).includes(w))).slice(0, 40);
        out = list.length ? list.map((e) => `${e.date} : ${e.text}${notes[e.date] ? ` Note de Raphaël : ${notes[e.date]}` : ""}`).join("\n") : "Aucune page du journal pour cette recherche (le passé se remplit chaque nuit).";
      } else if (u.name === "start_experiment") {
        const { listExperiments, saveExperiments } = await import("@/lib/experiments");
        const { matchDishes } = await import("@/lib/incidentsStore");
        const { found } = await matchDishes(((input.dishes as unknown as string[]) ?? []).map(String));
        const exp = { id: crypto.randomUUID(), title: String(input.title).slice(0, 120), kind: (String(input.kind ?? "autre")) as "autre", start: String(input.start), end: input.end ? String(input.end) : undefined, dishes: found, note: input.note ? String(input.note) : undefined, createdAt: new Date().toISOString(), verdicts: [] };
        await saveExperiments([...(await listExperiments()), exp]);
        if (currentPage !== "experiences" && visible.some((m) => m.id === "experiences")) { currentPage = "experiences"; actions.push({ type: "navigate", page: "experiences" }); }
        out = `Expérience lancée : « ${exp.title} » à partir du ${exp.start}${found.length ? ` (plats suivis : ${found.join(", ")})` : ""}. Premier verdict lundi matin ; il faut au moins 7 jours ouverts pour conclure.`;
      } else if (u.name === "experiment_verdict") {
        const { listExperiments, verdictFor } = await import("@/lib/experiments");
        const q = String(input.title).toLowerCase();
        const exp = (await listExperiments()).find((e) => e.title.toLowerCase().includes(q) || q.includes(e.title.toLowerCase()));
        if (!exp) out = "Expérience introuvable dans le carnet.";
        else { const r = await verdictFor(exp.id); const v = r.verdicts[0]; out = `${v.summary}${v.warnings.length ? ` À noter : ${v.warnings.join(" ; ")}.` : ""} Détail : ${v.measures.map((m) => `${m.label} ${m.effect >= 0 ? "+" : ""}${m.effect} % (réel ${Math.round(m.actual)} contre ${Math.round(m.baseline)} attendus)`).join(" ; ")}`; }
      } else if (u.name === "add_incident") {
        try {
          const { matchDishes, upsertIncident } = await import("@/lib/incidentsStore");
          const { found, unknown } = await matchDishes(((input.dishes as unknown as string[]) ?? []).map(String));
          const manual = input.lost_covers !== undefined || input.lost_ca !== undefined ? { covers: input.lost_covers === undefined ? undefined : Number(input.lost_covers), ca: input.lost_ca === undefined ? undefined : Number(input.lost_ca) } : undefined;
          const inc = await upsertIncident({ date: String(input.date), service: String(input.service) as "midi" | "soir" | "jour", type: String(input.type ?? "autre") as "autre", text: String(input.text), dishes: found, manual }, user.id);
          actions.push({ type: "refresh", target: "incidents" }, { type: "refresh", target: "calendar" });
          out = `Incident noté (${inc.date}, ${inc.service}) : ${inc.text}${found.length ? ` ; indisponible : ${found.join(", ")}` : " ; tout le service"}. Incidence estimée : ${inc.impact?.detail ?? "à calculer"}. Il apparaît dans l'Agenda et les prévisions en tiennent compte.${unknown.length ? ` Plat introuvable dans la caisse : ${unknown.join(", ")} (demander le nom exact).` : ""}`;
        } catch (e) { out = e instanceof Error ? e.message : "échec"; }
      } else if (u.name === "labels_from_library") {
        const asked = ((input.products as unknown as string[]) ?? []).map(String).filter(Boolean);
        const copies = Math.max(1, Math.min(30, Number(input.quantity) || 1));
        const found: Label[] = [], missing: string[] = [], ambiguous: string[] = [];
        for (const q of asked) {
          const r = await searchLabels(q, 5);
          if (!r.length) { missing.push(q); continue; }
          const top = r.filter((x) => x.score === r[0].score);
          if (top.length > 1 && r[0].score < 1) { ambiguous.push(`${q} : ${top.map((x) => [x.nom, x.sous1, x.marque, x.contenance ? `${x.contenance}${x.unite}` : ""].filter(Boolean).join(" ")).join(" / ")}`); continue; }
          const { score: _s, savedAt: _a, ...l } = r[0];
          for (let i = 0; i < copies; i++) found.push({ ...l, boutique: true });
        }
        if (found.length) {
          await kvSet("labels:draft", { title: `Étiquettes refaites · ${asked.join(", ")}`, createdAt: new Date().toISOString(), labels: found });
          if (currentPage !== "boutique" && visible.some((m) => m.id === "boutique")) { currentPage = "boutique"; actions.push({ type: "navigate", page: "boutique" }); }
          actions.push({ type: "refresh", target: "labels" });
        }
        out = [
          found.length ? `${found.length} étiquette(s) prête(s) : ${[...new Set(found.map((l) => `${l.nom} ${l.sous1} (${l.prix} €)`))].join(", ")}. L'utilisateur vérifie le prix puis clique « Télécharger les étiquettes ».` : "",
          ambiguous.length ? `Plusieurs étiquettes possibles, demander laquelle : ${ambiguous.join(" ; ")}` : "",
          missing.length ? `Jamais faite(s), introuvable(s) dans la bibliothèque : ${missing.join(", ")} (proposer de la préparer depuis la facture du fournisseur).` : "",
        ].filter(Boolean).join("\n");
      } else if (u.name === "set_closure") {
        const from = String(input.from ?? ""), to = String(input.to || input.from || "");
        const list = await listClosures();
        const next = input.remove
          ? list.filter((c) => !(c.from <= to && c.to >= from))
          : [...list.filter((c) => !(c.from <= to && c.to >= from)), { id: crypto.randomUUID(), from, to, label: String(input.label ?? "Fermeture") }];
        await saveClosures(next);
        actions.push({ type: "refresh", target: "closures" });
        out = input.remove ? "Fermeture retirée." : `Fermeture enregistrée du ${from} au ${to} inclus. Les projections et prévisions en tiennent compte.`;
      } else if (u.name === "find_ticket") {
        try {
          const date = String(input.date ?? ""), amount = Number(input.amount);
          const r = await findTickets(date, amount);
          await kvSet(`tickets:last:${user.id}`, { date, amount });
          if (currentPage !== "tickets" && visible.some((m) => m.id === "tickets")) { currentPage = "tickets"; actions.push({ type: "navigate", page: "tickets" }); }
          actions.push({ type: "refresh", target: "tickets" });
          out = r.tickets.length
            ? `${r.exact ? "" : "Aucun ticket au montant exact ; les plus proches : "}${r.tickets.map((t) => `n° ${t.ref} à ${new Date(t.createdAt).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}, ${t.ttc} €`).join(" ; ")}. Affiché dans l'onglet Tickets clients : l'utilisateur clique « Ticket détaillé » ou « Sans détail ».`
            : "Aucun ticket ce jour-là à ce montant (ni à 2 € près).";
        } catch (e) {
          out = e instanceof Error ? e.message : "échec";
        }
      } else if (u.name === "add_studio_preset") {
        const presets = await kvGet<Array<Record<string, string>>>("studio:presets", []);
        presets.push({ id: crypto.randomUUID(), kind: String(input.kind), label: String(input.label), instruction: String(input.instruction), createdBy: "chat" });
        await kvSet("studio:presets", presets);
        actions.push({ type: "refresh", target: "studio" });
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: out });
    }
    convo.push({ role: "user", content: results });
  }
  return NextResponse.json({ reply: "C'est fait.", actions, page: currentPage });
}
