import { getDb } from "@/lib/db/client";
import { authenticateSite, clientIp, enforceRateLimit, errorResponse } from "@/lib/public-api/auth";
import { getPublicWorkshopInfo } from "@/lib/public-api/workshop-info";

/** Public workshop profile: contact, hours, bookable catalog, FAQ, booking rules. */
export async function GET(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "online_booking");
    await enforceRateLimit(`info:${workshop.id}:${clientIp(request)}`, 120, 60);
    const info = await getPublicWorkshopInfo(getDb(), workshop);
    return Response.json(info, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    return errorResponse(err);
  }
}
