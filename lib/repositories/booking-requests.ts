import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { bookingRequests, jobs } from "@/lib/db/schema";
import { createJob } from "./jobs";
import type { BookingRequest, Job } from "./types";
import { serviceLabelFor } from "@/lib/domain/services";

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
 * True if every mechanic already has a job at this exact date/slot — a
 * simple exact-match conflict hint, not full interval overlap.
 */
export async function hasSlotConflict(
  date: string,
  slot: string
): Promise<boolean> {
  const { listMechanics } = await import("./mechanics");
  const mechanicsList = await listMechanics();
  if (mechanicsList.length === 0) return false;

  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select({ mechanicId: jobs.mechanicId })
    .from(jobs)
    .where(
      and(
        eq(jobs.workshopId, workshopId),
        eq(jobs.date, date),
        eq(jobs.slot, slot)
      )
    );

  const busyThisSlot = new Set(
    rows.filter((r) => r.mechanicId).map((r) => r.mechanicId as string)
  );

  return mechanicsList.every((m) => busyThisSlot.has(m.id));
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

export async function acceptBookingRequest(
  id: string,
  mechanicId?: string | null
): Promise<Job> {
  const request = await getPendingRequest(id);

  const job = await createJob({
    customerId: request.customerId,
    vehicleId: request.vehicleId,
    customerName: request.customerName,
    customerPhone: request.phone,
    vehicleMake: request.vehicleMake,
    vehicleModel: request.vehicleModel,
    licensePlate: request.licensePlate,
    vehicleHsn: request.vehicleHsn,
    vehicleTsn: request.vehicleTsn,
    mileageKm: request.mileageKm,
    serviceType: request.serviceType,
    serviceLabel: serviceLabelFor(request.serviceType),
    date: request.requestedDate,
    slot: request.requestedSlot,
    durationMinutes: request.durationMinutes,
    mechanicId: mechanicId ?? null,
    source: request.source === "phone" ? "phone" : "website",
    notes: request.note,
  });

  const { db } = await getStaffScope();
  await db
    .update(bookingRequests)
    .set({ status: "angenommen", jobId: job.id })
    .where(eq(bookingRequests.id, request.id));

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
