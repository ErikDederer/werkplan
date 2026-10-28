// Stores the URL and secret pg_cron uses to call WerkPlan's internal
// endpoints in Supabase Vault (never in a migration):
//
//   APP_URL=https://werkplan.vercel.app npx tsx scripts/set-cron-secrets.ts
//
// CRON_SECRET is read from .env.local and must match the CRON_SECRET of the
// Vercel deployment.
import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local" });

async function main() {
  const url = process.env.APP_URL;
  const secret = process.env.CRON_SECRET;
  if (!url || !secret || !process.env.SUPABASE_DB_URL) {
    console.error("APP_URL, CRON_SECRET und SUPABASE_DB_URL werden benötigt.");
    process.exit(1);
  }
  const sql = postgres(process.env.SUPABASE_DB_URL, { prepare: false });
  for (const [name, value] of [["werkplan_app_url", url], ["werkplan_cron_secret", secret]] as const) {
    const [existing] = await sql`select id from vault.secrets where name = ${name}`;
    if (existing) await sql`select vault.update_secret(${existing.id}, ${value})`;
    else await sql`select vault.create_secret(${value}, ${name})`;
    console.log(`✔ ${name}`);
  }
  await sql.end();
}

main();
