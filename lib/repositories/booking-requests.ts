import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { bookingRequests } from "@/lib/db/schema";
import { acceptBookingRequestFor } from "@/lib/scheduling/accept-request";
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

/**
 * Books the request through the slot engine — mechanic and bay are
 * assigned automatically — at the requested time or at `startsAt` if staff
 * chose an alternative. Throws SlotUnavailableError if that time is taken.
 */
export async function acceptBookingRequest(
  id: string,
  startsAt?: Date
): Promise<Job> {
  const { db, workshopId } = await getStaffScope();
  const workshop = await getCurrentWorkshop();
  const { jobId } = await acceptBookingRequestFor(db, { id: workshopId, timezone: workshop.timezone }, id, startsAt);
  const job = await getJob(jobId);
  if (!job) throw new Error("Auftrag nicht gefunden.");
  return job;
}

export async function declineBookingRequest(id: string): Promise<void> {
  const { db, workshopId } = await getStaffScope();
  const updated = await db
    .update(bookingRequests)
    .set({ status: "abgelehnt" })
    .where(and(eq(bookingRequests.id, id), eq(bookingRequests.workshopId, workshopId)))
    .returning({ id: bookingRequests.id });
  if (updated.length === 0) throw new Error("Anfrage nicht gefunden.");
}
