// Lecture centralisée de la configuration. Côté serveur uniquement.
export const env = {
  users: process.env.HUB_USERS ?? "",
  sessionSecret: process.env.SESSION_SECRET ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  zeltyKey: process.env.ZELTY_API_KEY ?? "",
  zeltyBase: process.env.ZELTY_API_BASE || "https://api.zelty.fr/2.7",
  supabaseUrl: normalizeSupabaseUrl(process.env.SUPABASE_URL ?? ""),
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  driveBridgeUrl: process.env.DRIVE_BRIDGE_URL ?? "",
  driveBridgeSecret: process.env.DRIVE_BRIDGE_SECRET ?? "",
  weatherLat: Number(process.env.WEATHER_LAT || 43.4911),
  weatherLon: Number(process.env.WEATHER_LON || 5.3752),
};

export const connected = {
  claude: () => Boolean(env.anthropicKey),
  zelty: () => Boolean(env.zeltyKey),
  supabase: () => Boolean(env.supabaseUrl && env.supabaseKey),
  drive: () => Boolean(env.driveBridgeUrl && env.driveBridgeSecret),
  sheet: () => Boolean(env.driveBridgeUrl && env.driveBridgeSecret),
};

/** Accepte aussi une URL collée avec /rest/v1, un slash final ou le lien du tableau de bord Supabase. */
function normalizeSupabaseUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  const dash = v.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dash) return `https://${dash[1]}.supabase.co`;
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    return `${u.protocol}//${u.host}`;
  } catch {
    return v;
  }
}
