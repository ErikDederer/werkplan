import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { authenticateMember, isManager, preflight } from "@/lib/mobile-api/auth";
import { mobileRoute, noStore } from "@/lib/mobile-api/handler";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import { ApiError } from "@/lib/public-api/auth";
import { acceptBookingRequestFor, RequestNotFoundError } from "@/lib/scheduling/accept-request";
import { SlotUnavailableError, UnknownServiceError } from "@/lib/scheduling/booking";

export const OPTIONS = preflight;

/**
 * Meister accepts a request in the app through the slot engine – mechanic
 * and bay are assigned automatically, like in the dashboard (decision 12).
 * Optional JSON body { startsAt } for an alternative time.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mobileRoute(async () => {
    const actor = await authenticateMember(request, "werkplan_dashboard");
    if (!isManager(actor)) throw new ApiError(403, "forbidden", "Nur Meister dürfen Anfragen annehmen.");
    const requestId = z.uuid().parse((await params).id);
    const body = z.object({ startsAt: z.iso.datetime().optional() }).catch({}).parse(await request.json().catch(() => ({})));
    try {
      const { jobId } = await acceptBookingRequestFor(
        getDb(),
        { id: actor.workshopId, timezone: actor.workshop.timezone },
        requestId,
        body.startsAt ? new Date(body.startsAt) : undefined
      );
      dispatchSoon(actor.workshopId);
      return Response.json({ jobId }, { status: 201, headers: noStore });
    } catch (err) {
      if (err instanceof SlotUnavailableError) throw new ApiError(409, "slot_unavailable", err.message);
      if (err instanceof RequestNotFoundError || err instanceof UnknownServiceError) throw new ApiError(404, "not_found", err.message);
      throw err;
    }
  });
}
