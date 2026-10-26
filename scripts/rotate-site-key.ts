// Issues a new website API key for a workshop and stores only its hash.
// The old key stops working immediately. Usage:
//   npx tsx scripts/rotate-site-key.ts autowerkstatt-nord
// Put the printed key into the website's WERKPLAN_API_KEY (server env only).
import { config } from "dotenv";
import postgres from "postgres";
import { generateApiKey, hashApiKey } from "../lib/public-api/keys";

config({ path: ".env.local" });

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: npx tsx scripts/rotate-site-key.ts <workshop-slug>");
  process.exit(1);
}
const url = process.env.SUPABASE_DB_URL_MIGRATE ?? process.env.SUPABASE_DB_URL;
if (!url) throw new Error("SUPABASE_DB_URL ist nicht gesetzt.");

async function main(connectionString: string) {
  const sql = postgres(connectionString, { prepare: false });
  const key = generateApiKey();
  const rows = await sql`update workshops set site_api_key_hash = ${hashApiKey(key)} where slug = ${slug} returning name`;
  await sql.end();
  if (rows.length === 0) {
    console.error(`Keine Werkstatt mit Slug "${slug}".`);
    process.exit(1);
  }
  console.log(`Neuer Website-Schlüssel für ${rows[0].name}:\n${key}`);
}

main(url);
