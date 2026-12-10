// Stockage clé → valeur.
// En production : table Supabase "kv" (voir supabase/schema.sql).
// En local sans Supabase : fichier .data/store.json.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { promises as fs } from "fs";
import path from "path";
import { env, connected } from "./env";

let client: SupabaseClient | null = null;
function sb(): SupabaseClient {
  if (!client) client = createClient(env.supabaseUrl, env.supabaseKey, { auth: { persistSession: false } });
  return client;
}

const FILE = path.join(process.cwd(), ".data", "store.json");

async function readFile(): Promise<Record<string, unknown>> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch {
    return {};
  }
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  if (connected.supabase()) {
    const { data, error } = await sb().from("kv").select("value").eq("key", key).maybeSingle();
    if (error) {
      // Lecture impossible : on affiche quand même la page avec les valeurs par défaut.
      console.error(`Supabase (lecture ${key}) : ${error.message}`);
      return fallback;
    }
    return (data?.value as T) ?? fallback;
  }
  const all = await readFile();
  return (all[key] as T) ?? fallback;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  if (connected.supabase()) {
    const { error } = await sb().from("kv").upsert({ key, value, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Supabase : ${error.message}`);
    return;
  }
  const all = await readFile();
  all[key] = value;
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(all, null, 2));
}

/** Liste les entrées dont la clé commence par un préfixe. */
export async function kvList<T>(prefix: string): Promise<Array<{ key: string; value: T }>> {
  if (connected.supabase()) {
    const { data, error } = await sb().from("kv").select("key,value").like("key", `${prefix}%`);
    if (error) throw new Error(`Supabase : ${error.message}`);
    return (data ?? []) as Array<{ key: string; value: T }>;
  }
  const all = await readFile();
  return Object.entries(all)
    .filter(([k]) => k.startsWith(prefix))
    .map(([key, value]) => ({ key, value: value as T }));
}
