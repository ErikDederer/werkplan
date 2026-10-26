import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Lazily-initialized so importing this module doesn't crash builds/tests
 * that never touch the database (e.g. static pages). Throws with a clear
 * message the first time a query actually runs without SUPABASE_DB_URL set.
 */
let cached: ReturnType<typeof drizzle<typeof schema>> | null = null;

export function getDb() {
  if (cached) return cached;

  const connectionString = process.env.SUPABASE_DB_URL;
  if (!connectionString) {
    throw new Error(
      "SUPABASE_DB_URL ist nicht gesetzt. Siehe .env.example für die Supabase-Verbindung."
    );
  }

  const client = postgres(connectionString, { prepare: false });
  cached = drizzle(client, { schema });
  return cached;
}

export type Db = ReturnType<typeof getDb>;
/** The handle passed to db.transaction() callbacks. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
