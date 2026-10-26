import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { bookingRequests } from "@/lib/db/schema";
import { bookAppointment, UnknownServiceError } from "@/lib/scheduling/booking";
import { loadServices } from "@/lib/scheduling/context";
import { zonedToUtc } from "@/lib/scheduling/time";
import { getJob } from "./jobs";
import { getCurrentWorkshop } from "./workshops";
import type { BookingRequest, Job } from "./types";

function toBookingRequest(
  row: typeof bookingRequests.$inferSelect
): BookingRequest {
  return {
    id: row.id,
    customerName: row.customerName,
    phone: row.phone,
    email: row.email,
    preferredLanguage: row.preferredLanguage,
    vehicleMake: row.vehicleMake,
    vehicleModel: row.vehicleModel,
    licensePlate: row.licensePlate,
    mileageKm: row.mileageKm,
    serviceId: row.serviceId,
    serviceType: row.serviceType,
    startsAt: row.startsAt?.toISOString() ?? null,
    requestedDate: row.requestedDate,
    requestedSlot: row.requestedSlot,
    durationMinutes: row.durationMinutes,
    note: row.note,
    status: row.status as BookingRequest["status"],
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listPendingBookingRequests(): Promise<
  BookingRequest[]
> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(bookingRequests)
    .where(
      and(
        eq(bookingRequests.workshopId, workshopId),
        eq(bookingRequests.status, "neu")
      )
    )
    .orderBy(asc(bookingRequests.createdAt));
  return rows.map(toBookingRequest);
}

export async function countPendingBookingRequests(): Promise<number> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select({ n: count() })
    .from(bookingRequests)
    .where(
      and(
        eq(bookingRequests.workshopId, workshopId),
        eq(bookingRequests.status, "neu")
      )
    );
  return row?.n ?? 0;
}

async function getPendingRequest(id: string) {
  const { db, workshopId } = await getStaffScope();
  const [request] = await db
    .select()
    .from(bookingRequests)
    .where(
      and(
        eq(bookingRequests.id, id),
        eq(bookingRequests.workshopId, workshopId)
      )
    );
  if (!request) throw new Error("Anfrage nicht gefunden.");
  return request;
}

/**
 * Books the request through the slot engine — mechanic and bay are
 * assigned automatically — at the requested time or at `startsAt` if staff
 * chose an alternative. Throws SlotUnavailableError if that time is taken.
 */
export async function acceptBookingRequest(
  id: string,
  startsAt?: Date
): Promise<Job> {
  const request = await getPendingRequest(id);
  const { db, workshopId } = await getStaffScope();

  const serviceIds = request.serviceId
    ? [request.serviceId]
    : (await loadServices(db, workshopId, { slugs: [request.serviceType] })).map((s) => s.id);
  if (serviceIds.length === 0) throw new UnknownServiceError();

  const workshop = await getCurrentWorkshop();
  const booked = await bookAppointment(db, {
    workshopId,
    serviceIds,
    startsAt:
      startsAt ??
      request.startsAt ??
      zonedToUtc(request.requestedDate, request.requestedSlot, workshop.timezone),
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
    .set({
      status: "angenommen",
      jobId: booked.jobId,
      customerId: booked.customerId,
      vehicleId: booked.vehicleId,
    })
    .where(eq(bookingRequests.id, request.id));

  const job = await getJob(booked.jobId);
  if (!job) throw new Error("Auftrag nicht gefunden.");
  return job;
}

export async function declineBookingRequest(id: string): Promise<void> {
  const request = await getPendingRequest(id);
  const { db } = await getStaffScope();
  await db
    .update(bookingRequests)
    .set({ status: "abgelehnt" })
    .where(eq(bookingRequests.id, request.id));
}
