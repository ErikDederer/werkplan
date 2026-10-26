import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  ApiError,
  authenticateSite,
  clientIp,
  enforceRateLimit,
  errorResponse,
} from "@/lib/public-api/auth";
import { loadSchedulingContext, loadServices } from "@/lib/scheduling/context";
import { findFreeSlots } from "@/lib/scheduling/engine";
import { computeRequirements } from "@/lib/scheduling/requirements";
import { addDays } from "@/lib/scheduling/time";

const querySchema = z
  .object({
    services: z
      .string()
      .transform((v) => v.split(",").filter(Boolean))
      .pipe(z.array(z.uuid()).min(1).max(5)),
    from: z.iso.date(),
    to: z.iso.date(),
    limit: z.coerce.number().int().min(1).max(300).default(300),
  })
  .refine((q) => q.to >= q.from && q.to <= addDays(q.from, 31), {
    message: "Zeitraum: höchstens 31 Tage.",
  });

/**
 * Free start times for the given services. Only times are exposed — never
 * which mechanic or bay would be used.
 */
export async function GET(request: Request) {
  try {
    const { workshop } = await authenticateSite(request, "online_booking");
    await enforceRateLimit(`slots:${workshop.id}:${clientIp(request)}`, 120, 60);

    const params = Object.fromEntries(new URL(request.url).searchParams);
    const parsed = querySchema.safeParse(params);
    if (!parsed.success) {
      throw new ApiError(400, "invalid_query", parsed.error.issues[0]?.message ?? "Ungültige Anfrage.");
    }
    const q = parsed.data;
    const db = getDb();
    const catalog = await loadServices(db, workshop.id, { ids: q.services });
    if (catalog.length !== q.services.length) {
      throw new ApiError(422, "unknown_service", "Unbekannte oder inaktive Leistung.");
    }
    const req = computeRequirements(catalog);
    const ctx = await loadSchedulingContext(db, workshop.id, q.from, q.to);
    const slots = findFreeSlots(ctx, req, { from: q.from, to: q.to, now: new Date(), limit: q.limit });

    return Response.json(
      {
        durationMinutes: req.durationMinutes,
        slots: slots.map((s) => ({ date: s.date, time: s.time, startsAt: s.startsAt.toISOString() })),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return errorResponse(err);
  }
}
