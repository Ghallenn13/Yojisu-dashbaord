// Classes communes (thème Sumi).
export const btnGold = "rounded-lg bg-gold text-bg font-semibold px-4 min-h-11 text-sm disabled:opacity-50";
export const btnLine = "rounded-lg border border-line-2 text-ink px-4 min-h-11 text-sm";
export const input = "rounded-lg border border-line-2 bg-bg px-3 py-2.5 text-sm text-ink placeholder:text-muted";
export const pill = (on: boolean) =>
  `rounded-lg px-3 min-h-9 text-xs ${on ? "bg-gold text-bg font-semibold" : "border border-line-2 text-ink-2"}`;
export const eur = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Erreur");
  return d as T;
}
export async function sendJson<T>(url: string, method: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error ?? "Erreur");
  return d as T;
}
