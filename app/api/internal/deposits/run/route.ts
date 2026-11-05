import { getDb } from "@/lib/db/client";
import { isAuthorizedCron } from "@/lib/internal/cron-auth";
import { runRefunds } from "@/lib/deposits/service";

/** pg_cron every 10 minutes when refunds are due (cancelled in time). */
export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  return Response.json(await runRefunds(getDb()), { headers: { "Cache-Control": "no-store" } });
}
