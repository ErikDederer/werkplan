import { getDb } from "@/lib/db/client";
import { isAuthorizedCron } from "@/lib/internal/cron-auth";
import { runDocumentRetention } from "@/lib/documents/scan";

/** Daily (pg_cron 03:17 UTC): deletes expired document images through the Storage API. */
export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const documents = await runDocumentRetention(getDb());
  return Response.json({ documents }, { headers: { "Cache-Control": "no-store" } });
}
