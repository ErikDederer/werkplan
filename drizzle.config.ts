import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

config({ path: ".env.local" });
config(); // fall back to .env if present

// `generate` only diffs schema.ts against ./drizzle and needs no live
// connection; `migrate` does. Falls back to a placeholder so `generate`
// works before SUPABASE_DB_URL is configured.
const connectionString =
  process.env.SUPABASE_DB_URL_MIGRATE ??
  process.env.SUPABASE_DB_URL ??
  "postgresql://placeholder:placeholder@localhost:5432/placeholder";

export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: connectionString },
  strict: true,
  verbose: true,
});
