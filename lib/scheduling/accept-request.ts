import "server-only";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { bookingRequests } from "@/lib/db/schema";
import { bookAppointment, UnknownServiceError } from "./booking";
import { loadServices } from "./context";
import { zonedToUtc } from "./time";

export class RequestNotFoundError extends Error {
  constructor() {
    super("Anfrage nicht gefunden oder bereits bearbeitet.");
    this.name = "RequestNotFoundError";
  }
}

/**
 * Accepts an open booking request through the slot engine (mechanic and
 * bay assigned automatically). Shared by the dashboard and the mobile API
 * (decision 12), so both accept by the same rules.
 */
export async function acceptBookingRequestFor(
  db: Db,
  workshop: { id: string; timezone: string },
  requestId: string,
  startsAt?: Date
): Promise<{ jobId: string }> {
  const [request] = await db
    .select()
    .from(bookingRequests)
    .where(and(eq(bookingRequests.id, requestId), eq(bookingRequests.workshopId, workshop.id)));
  if (!request || request.status !== "neu") throw new RequestNotFoundError();

  const serviceIds = request.serviceId
    ? [request.serviceId]
    : (await loadServices(db, workshop.id, { slugs: [request.serviceType] })).map((s) => s.id);
  if (serviceIds.length === 0) throw new UnknownServiceError();

  const booked = await bookAppointment(db, {
    workshopId: workshop.id,
    serviceIds,
    startsAt:
      startsAt ?? request.startsAt ?? zonedToUtc(request.requestedDate, request.requestedSlot, workshop.timezone),
    customer: {
      name: request.customerName,
      phone: request.phone,
      email: request.email,
      preferredLanguage: request.preferredLanguage,
    },
    vehicle: {
      licensePlate: request.licensePlate,
      make: request.vehicleMake,
      model: request.vehicleModel,
      hsn: request.vehicleHsn,
      tsn: request.vehicleTsn,
      mileageKm: request.mileageKm,
    },
    notes: request.note,
    source: request.source === "phone" ? "phone" : request.source === "ai_chat" ? "ai_chat" : "website",
    createdByAi: request.source === "ai_chat",
    actor: "staff",
  });

  await db
    .update(bookingRequests)
    .set({ status: "angenommen", jobId: booked.jobId, customerId: booked.customerId, vehicleId: booked.vehicleId })
    .where(eq(bookingRequests.id, request.id));
  return { jobId: booked.jobId };
}
