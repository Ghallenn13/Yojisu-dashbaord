// Lecture centralisée de la configuration. Côté serveur uniquement.
export const env = {
  users: process.env.HUB_USERS ?? "",
  sessionSecret: process.env.SESSION_SECRET ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
  zeltyKey: process.env.ZELTY_API_KEY ?? "",
  zeltyBase: process.env.ZELTY_API_BASE || "https://api.zelty.fr/2.7",
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  googleServiceAccount: process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "",
  driveInboxFolderId: process.env.DRIVE_INBOX_FOLDER_ID ?? "",
  invoicesSheetId: process.env.INVOICES_SHEET_ID ?? "",
  weatherLat: Number(process.env.WEATHER_LAT || 43.4911),
  weatherLon: Number(process.env.WEATHER_LON || 5.3752),
};

export const connected = {
  claude: () => Boolean(env.anthropicKey),
  zelty: () => Boolean(env.zeltyKey),
  supabase: () => Boolean(env.supabaseUrl && env.supabaseKey),
  drive: () => Boolean(env.googleServiceAccount && env.driveInboxFolderId),
  sheet: () => Boolean(env.googleServiceAccount && env.invoicesSheetId),
};
