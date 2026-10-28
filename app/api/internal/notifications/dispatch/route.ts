import { getDb } from "@/lib/db/client";
import { isAuthorizedCron } from "@/lib/internal/cron-auth";
import { dispatchDueNotifications } from "@/lib/notifications/dispatch";

// First messages in a new language include a translation round-trip.
export const maxDuration = 60;

/** Sends due notifications. Called every minute by pg_cron when something is due. */
export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const summary = await dispatchDueNotifications(getDb(), { budgetMs: 45_000 });
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}
