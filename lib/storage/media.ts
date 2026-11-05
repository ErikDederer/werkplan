import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { appUrl } from "@/lib/notifications/links";

/**
 * Private files (inspection photos, voice notes, scanned documents) in
 * Supabase Storage. Only this server writes, with the service-role key;
 * members read their workshop's folder through RLS on storage.objects.
 * Paths always start with the workshop id: <workshop>/<area>/<id>/<file>.
 *
 * Demo data references placeholder files as "demo/…"; they are served
 * from /public/demo-media and never touch Storage.
 */

export type Bucket = "inspection-media" | "documents";

export class StorageUnavailableError extends Error {
  constructor() {
    super("Dateispeicher ist nicht konfiguriert (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
    this.name = "StorageUnavailableError";
  }
}

let client: SupabaseClient | null = null;

export function isStorageConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function storage() {
  if (!isStorageConfigured()) throw new StorageUnavailableError();
  client ??= createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client.storage;
}

export const isDemoPath = (path: string) => path.startsWith("demo/");

export async function putFile(bucket: Bucket, path: string, body: ArrayBuffer | Uint8Array, contentType: string) {
  const { error } = await storage().from(bucket).upload(path, body, { contentType, upsert: false });
  if (error) throw new Error(`Upload fehlgeschlagen: ${error.message}`);
}

export async function readFile(bucket: Bucket, path: string): Promise<{ bytes: Uint8Array; type: string }> {
  const { data, error } = await storage().from(bucket).download(path);
  if (error || !data) throw new Error(`Datei nicht lesbar: ${error?.message ?? path}`);
  return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type };
}

/** Time-limited URLs for display; demo placeholders map to static files. */
export async function signedUrls(bucket: Bucket, paths: string[], ttlSeconds = 3600): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const real = paths.filter((p) => !isDemoPath(p));
  for (const p of paths) if (isDemoPath(p)) result.set(p, `${appUrl()}/demo-media/${p.slice(5)}`);
  if (real.length === 0 || !isStorageConfigured()) return result;
  const { data, error } = await storage().from(bucket).createSignedUrls(real, ttlSeconds);
  if (error) {
    console.error("[storage] signed urls", error.message);
    return result;
  }
  for (const item of data ?? []) if (item.path && item.signedUrl) result.set(item.path, item.signedUrl);
  return result;
}

export async function removeFiles(bucket: Bucket, paths: string[]): Promise<void> {
  const real = paths.filter((p) => !isDemoPath(p));
  if (real.length === 0) return;
  const { error } = await storage().from(bucket).remove(real);
  if (error) throw new Error(`Löschen fehlgeschlagen: ${error.message}`);
}

/** All object paths below a prefix (one level of folders per call; used by retention). */
export async function listFiles(bucket: Bucket, prefix: string): Promise<{ path: string; createdAt: string | null }[]> {
  const { data, error } = await storage().from(bucket).list(prefix, { limit: 1000 });
  if (error) throw new Error(error.message);
  return (data ?? []).map((o) => ({ path: `${prefix}/${o.name}`, createdAt: o.created_at ?? null }));
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic",
  "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac",
  "audio/mpeg": "mp3", "audio/webm": "webm", "audio/wav": "wav", "audio/x-wav": "wav",
};

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];
export const AUDIO_TYPES = ["audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/mpeg", "audio/webm", "audio/wav", "audio/x-wav"];

export function extensionFor(type: string): string {
  return EXT[type] ?? "bin";
}
