import { config } from "dotenv";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { seedDatabase } from "./seed-data";

config({ path: ".env.local" });
config(); // fall back to .env if present

const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) {
  throw new Error("SUPABASE_DB_URL ist nicht gesetzt.");
}

const client = postgres(connectionString, { prepare: false });
const db = drizzle(client, { schema });

seedDatabase(db)
  .then(({ jobs, parts, bookingRequests }) => {
    console.log(
      `Fertig: 4 Mechaniker, ${jobs} Aufträge, ${parts} Ersatzteile, ${bookingRequests} Online-Anfragen.`
    );
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => client.end());
