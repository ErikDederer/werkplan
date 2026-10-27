import { config } from "dotenv";
import postgres from "postgres";

config({ path: ".env.local" });
config(); // fall back to .env if present

// The seed lives in the database (supabase/migrations/*_demo_seed_*.sql) so
// the nightly pg_cron reset and this script produce identical demo data.
const connectionString =
  process.env.SUPABASE_DB_URL_MIGRATE ?? process.env.SUPABASE_DB_URL;
if (!connectionString) {
  throw new Error("SUPABASE_DB_URL ist nicht gesetzt.");
}

const client = postgres(connectionString, { prepare: false });

client`select * from demo_admin.reset_werkplan_demo()`
  .then(([result]) => {
    console.log(
      `Fertig: ${result.job_count} Aufträge, ${result.customer_count} Kunden, ${result.request_count} offene Anfragen.`
    );
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
