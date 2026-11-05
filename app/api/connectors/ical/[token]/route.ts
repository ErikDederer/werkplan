import { getDb } from "@/lib/db/client";
import { workshops } from "@/lib/db/schema";
import { feedCalendar } from "@/lib/connectors";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { verifyLinkToken } from "@/lib/notifications/links";
import { enforceRateLimit } from "@/lib/public-api/auth";
import { featuresOf } from "@/lib/workshops/features";

/**
 * iCal subscription feed of a workshop's bookings. The signed token names
 * the feed id from the workshop's settings; generating a new id in WerkPlan
 * revokes every old subscription URL.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, "");
  const link = verifyLinkToken(token, "ical");
  if (!link) return new Response("Ungültiger Kalender-Link.", { status: 404 });
  const db = getDb();
  const all = await db.select().from(workshops);
  const workshop = all.find((w) => {
    const ical = parseWorkshopSettings(w.settings).connectors.ical;
    return ical.enabled && ical.feedId === link.id;
  });
  if (!workshop || !(await featuresOf(db, workshop)).has("calendar_connector")) {
    return new Response("Ungültiger Kalender-Link.", { status: 404 });
  }
  // Calendar clients poll; this only stops runaway loops.
  await enforceRateLimit(`ical:${workshop.id}`, 600, 3600);
  return new Response(await feedCalendar(db, workshop), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${workshop.slug}.ics"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
