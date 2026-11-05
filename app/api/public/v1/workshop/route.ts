import { getDb } from "@/lib/db/client";
import { authenticateSite, clientIp, enforceRateLimit, errorResponse } from "@/lib/public-api/auth";
import { getPublicWorkshopInfo } from "@/lib/public-api/workshop-info";

/** Public workshop profile: contact, hours, bookable catalog, FAQ, booking rules. */
export async function GET(request: Request) {
  try {
    const { workshop, features } = await authenticateSite(request, "online_booking");
    await enforceRateLimit(`info:${workshop.id}:${clientIp(request)}`, 120, 60);
    const info = await getPublicWorkshopInfo(getDb(), workshop);
    if (!features.has("deposits")) info.services = info.services.map((s) => ({ ...s, depositCents: null }));
    // Lets the site show the chat launcher only when the plan includes it.
    return Response.json({ ...info, assistantEnabled: features.has("ai_chat"), documentScanEnabled: features.has("document_scan") }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    return errorResponse(err);
  }
}
