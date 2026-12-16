// Création / modification / suppression d'un incident, avec sa note « Incident » dans le calendrier.
import { kvGet, kvSet } from "./store";
import { computeImpact, listIncidents, saveIncidents, INCIDENT_TYPES, type Incident, type IncidentType, type Service } from "./incidents";
import { dishStats } from "./fichesData";

type Note = { id: string; date: string; text: string; visibility: "tous" | "direction" | "moi"; author: string; category?: string; incidentId?: string };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Retrouve les noms Zelty des plats cités (« yakiniku don » → « Yakiniku-don »). */
export async function matchDishes(names: string[]): Promise<{ found: string[]; unknown: string[] }> {
  const known = (await dishStats(60).catch(() => ({ list: [] as Array<{ dish: string }> }))).list.map((d) => d.dish);
  const found: string[] = [], unknown: string[] = [];
  for (const n of names.map((x) => x.trim()).filter(Boolean)) {
    const q = norm(n);
    const hit = known.find((k) => norm(k) === q) ?? known.find((k) => norm(k).replace(/ /g, "") === q.replace(/ /g, "")) ?? known.find((k) => norm(k).includes(q) || q.includes(norm(k)));
    if (hit) found.push(hit); else unknown.push(n);
  }
  return { found: [...new Set(found)], unknown };
}

const noteText = (i: Incident) => `Incident ${i.service === "jour" ? "journée" : i.service} : ${i.text}${i.dishes.length ? ` (indisponible : ${i.dishes.join(", ")})` : ""}`;

export async function upsertIncident(input: Partial<Incident> & { date: string; text: string }, author: string): Promise<Incident> {
  const list = await listIncidents();
  const prev = input.id ? list.find((x) => x.id === input.id) : undefined;
  const inc: Incident = {
    id: prev?.id ?? crypto.randomUUID(),
    date: input.date, service: (["midi", "soir", "jour"].includes(String(input.service)) ? input.service : "jour") as Service,
    type: (INCIDENT_TYPES.some((t) => t.id === input.type) ? input.type : "autre") as IncidentType,
    text: input.text.trim().slice(0, 200), dishes: (input.dishes ?? []).slice(0, 10),
    manual: input.manual && (input.manual.covers !== undefined || input.manual.ca !== undefined) ? input.manual : undefined,
    noteId: prev?.noteId, createdAt: prev?.createdAt ?? new Date().toISOString(), author: prev?.author ?? author,
  };
  inc.impact = await computeImpact(inc, list).catch(() => undefined);
  // Note du calendrier liée (catégorie Incident).
  const notes = await kvGet<Note[]>("notes:calendar", []);
  const note: Note = { id: inc.noteId ?? crypto.randomUUID(), date: inc.date, text: noteText(inc).slice(0, 300), visibility: "tous", author: inc.author, category: "incident", incidentId: inc.id };
  inc.noteId = note.id;
  await kvSet("notes:calendar", [...notes.filter((n) => n.id !== note.id), note]);
  await saveIncidents([...list.filter((x) => x.id !== inc.id), inc]);
  await kvSet("pred:cache", { at: 0, day: "", data: [] }); // les prévisions se recalculent avec l'incidence
  return inc;
}

export async function deleteIncident(id: string): Promise<void> {
  const list = await listIncidents();
  const inc = list.find((x) => x.id === id);
  await saveIncidents(list.filter((x) => x.id !== id));
  await kvSet("pred:cache", { at: 0, day: "", data: [] });
  if (inc?.noteId) {
    const notes = await kvGet<Note[]>("notes:calendar", []);
    await kvSet("notes:calendar", notes.filter((n) => n.id !== inc.noteId));
  }
}
