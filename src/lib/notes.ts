// Catégories des notes du calendrier (facultatives) et leurs couleurs.
export type NoteCategory = "reunion" | "evenement" | "urgent" | "verifier" | "incident";

export const NOTE_CATEGORIES: Array<{ id: NoteCategory; label: string; chip: string; dot: string }> = [
  { id: "reunion", label: "Réunion", chip: "bg-[#1e2a3a] text-[#a9c4e8]", dot: "#6f9fd8" },
  { id: "evenement", label: "Évènement", chip: "bg-[#2a1f3a] text-[#c9b0ec]", dot: "#a483d8" },
  { id: "urgent", label: "Urgent", chip: "bg-[#3a1c1a] text-[#f0907e]", dot: "#e0614a" },
  { id: "verifier", label: "À vérifier", chip: "bg-[#3a2914] text-[#f2b36b]", dot: "#e8964a" },
  { id: "incident", label: "Incident", chip: "bg-[#173230] text-[#8fd6cc]", dot: "#4fb3a6" },
];
export const NOTE_NEUTRAL = "bg-[#26241e] text-[#d8d2c2]";
export const categoryOf = (id?: string) => NOTE_CATEGORIES.find((c) => c.id === id);

/** AAAA-MM-JJ → JJ/MM/AA */
export const frShort = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y.slice(2)}` : iso;
};
