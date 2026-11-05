import { getDb } from "@/lib/db/client";
import { workshops } from "@/lib/db/schema";
import { isAuthorizedCron } from "@/lib/internal/cron-auth";
import { generateDigest, weekStartOf } from "@/lib/analytics/digest";
import { dispatchDueNotifications } from "@/lib/notifications/dispatch";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import { featuresOf } from "@/lib/workshops/features";

export const maxDuration = 300;

/** Mondays (pg_cron): digest of the previous week for every workshop with "ai_digest". */
export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const db = getDb();
  const done: { workshopId: string; status: string }[] = [];
  for (const w of await db.select().from(workshops)) {
    if (!(await featuresOf(db, w)).has("ai_digest")) continue;
    const lastWeek = weekStartOf(addDays(utcToZoned(new Date(), w.timezone).date, -7));
    try {
      const row = await generateDigest(db, w.id, lastWeek);
      done.push({ workshopId: w.id, status: row.status });
    } catch (err) {
      console.error("[digest] failed", w.id, err);
      done.push({ workshopId: w.id, status: "error" });
    }
  }
  await dispatchDueNotifications(db, { budgetMs: 30_000 });
  return Response.json({ done }, { headers: { "Cache-Control": "no-store" } });
}
