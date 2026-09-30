import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getStaffDb } from "@/lib/db/staff-client";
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
    vehicleMake: row.vehicleMake,
    vehicleModel: row.vehicleModel,
    licensePlate: row.licensePlate,
    mileageKm: row.mileageKm,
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
  const rows = await (await getStaffDb())
    .select()
    .from(bookingRequests)
    .where(eq(bookingRequests.status, "neu"))
    .orderBy(asc(bookingRequests.createdAt));
  return rows.map(toBookingRequest);
}

export async function countPendingBookingRequests(): Promise<number> {
  const rows = await listPendingBookingRequests();
  return rows.length;
}

/**
 * True if every mechanic already has a job at this exact date/slot — a
 * simple exact-match conflict hint for the demo, not full interval overlap.
 */
export async function hasSlotConflict(
  date: string,
  slot: string
): Promise<boolean> {
  const { listMechanics } = await import("./mechanics");
  const mechanicsList = await listMechanics();
  if (mechanicsList.length === 0) return false;

  const rows = await (await getStaffDb())
    .select({ mechanicId: jobs.mechanicId })
    .from(jobs)
    .where(and(eq(jobs.date, date), eq(jobs.slot, slot)));

  const busyThisSlot = new Set(
    rows.filter((r) => r.mechanicId).map((r) => r.mechanicId as string)
  );

  return mechanicsList.every((m) => busyThisSlot.has(m.id));
}

export async function acceptBookingRequest(
  id: string,
  mechanicId?: string | null
): Promise<Job> {
  const [request] = await (await getStaffDb())
    .select()
    .from(bookingRequests)
    .where(eq(bookingRequests.id, id));
  if (!request) throw new Error("Anfrage nicht gefunden.");

  const job = await createJob({
    customerName: request.customerName,
    customerPhone: request.phone,
    vehicleMake: request.vehicleMake,
    vehicleModel: request.vehicleModel,
    licensePlate: request.licensePlate,
    mileageKm: request.mileageKm,
    serviceType: request.serviceType,
    serviceLabel: serviceLabelFor(request.serviceType),
    date: request.requestedDate,
    slot: request.requestedSlot,
    durationMinutes: request.durationMinutes,
    mechanicId: mechanicId ?? null,
    notes: request.note,
  });

  await (await getStaffDb())
    .update(bookingRequests)
    .set({ status: "angenommen" })
    .where(eq(bookingRequests.id, id));

  return job;
}

export async function declineBookingRequest(id: string): Promise<void> {
  await (await getStaffDb())
    .update(bookingRequests)
    .set({ status: "abgelehnt" })
    .where(eq(bookingRequests.id, id));
}
