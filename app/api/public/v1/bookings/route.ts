import { getDb } from "@/lib/db/client";
import {
  ApiError,
  authenticateSite,
  clientIp,
  enforceRateLimit,
  errorResponse,
} from "@/lib/public-api/auth";
import { createPublicBooking, publicBookingSchema } from "@/lib/public-api/booking";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";

/** Books (or, in request mode, requests) a slot. 409 + alternatives if it's gone. */
export async function POST(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "online_booking");
    // Bookings are rarer than slot lookups: 5 per end user per hour.
    await enforceRateLimit(`booking:${workshop.id}:${clientIp(request)}`, 5, 3600);

    const body = await request.json().catch(() => null);
    const parsed = publicBookingSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "invalid_body", "Bitte überprüfen Sie Ihre Angaben.", {
        fields: parsed.error.issues.map((i) => i.path.join(".")),
      });
    }

    const result = await createPublicBooking(getDb(), workshop, parsed.data);
    dispatchSoon(workshop.id);
    // Internal ids are for server-side linking only.
    delete result.internal;
    return Response.json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
