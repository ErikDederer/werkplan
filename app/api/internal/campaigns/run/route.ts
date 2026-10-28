import { getDb } from "@/lib/db/client";
import { isAuthorizedCron } from "@/lib/internal/cron-auth";
import { runScheduledCampaigns } from "@/lib/notifications/campaigns";
import { dispatchDueNotifications } from "@/lib/notifications/dispatch";

export const maxDuration = 60;

/** Daily campaign run (pg_cron, 06:30 UTC). Sends right away; quiet hours still apply. */
export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const db = getDb();
  const runs = await runScheduledCampaigns(db);
  const dispatch = await dispatchDueNotifications(db, { budgetMs: 30_000 });
  return Response.json({ runs, dispatch }, { headers: { "Cache-Control": "no-store" } });
}
