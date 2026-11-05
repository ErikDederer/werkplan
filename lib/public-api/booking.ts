import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { bookingRequests, workshops } from "@/lib/db/schema";
import { SUPPORTED_LANGUAGES } from "@/lib/domain/workshop-settings";
import { bookAppointment, SlotUnavailableError, UnknownServiceError } from "@/lib/scheduling/booking";
import { loadSchedulingContext, loadServices } from "@/lib/scheduling/context";
import { findFreeSlots, findSlotAt } from "@/lib/scheduling/engine";
import { computeRequirements } from "@/lib/scheduling/requirements";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import { ApiError } from "./auth";
import { confirmScan } from "@/lib/documents/scan";
import { requireDepositFor } from "@/lib/deposits/service";
import { featuresOf } from "@/lib/workshops/features";

/** Bump when the consent wording on the website changes (stored per consent). */
export const CONSENT_VERSION = "de-2026-10";

export const publicBookingSchema = z.object({
  serviceIds: z.array(z.uuid()).min(1).max(5),
  startsAt: z.iso.datetime(),
  customer: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(6).max(30),
    email: z.email().max(254).optional().nullable(),
  }),
  vehicle: z.object({
    licensePlate: z.string().trim().min(4).max(12).regex(/^[A-ZÄÖÜ0-9 -]+$/i),
    make: z.string().trim().min(1).max(60),
    model: z.string().trim().min(1).max(60),
    hsn: z.string().regex(/^\d{4}$/).optional().nullable(),
    tsn: z.string().regex(/^[A-Z0-9]{3}$/i).optional().nullable(),
    mileageKm: z.number().int().min(0).max(999_999).optional().nullable(),
  }),
  notes: z.string().trim().max(500).optional().nullable(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default("de"),
  consents: z
    .object({
      /** Booking confirmation + reminder messages. */
      reminders: z.array(z.enum(["email", "sms", "whatsapp"])).max(3).default([]),
      /** HU, tyre season and service campaigns. */
      marketing: z.array(z.enum(["email", "sms", "whatsapp"])).max(3).default([]),
    })
    .default({ reminders: [], marketing: [] }),
  source: z.enum(["website", "ai_chat", "phone"]).default("website"),
  /** Scan from POST /document-scans whose data the customer confirmed in the form. */
  documentScanId: z.uuid().optional().nullable(),
});

export type PublicBookingInput = z.infer<typeof publicBookingSchema>;

export type PublicBookingResult = {
  status: "booked" | "requested";
  requestId: string;
  date: string;
  time: string;
  startsAt: string;
  endsAt: string;
  services: { nameDe: string; nameEn: string }[];
  /** Server-side only (AI tools link the conversation); stripped from API responses. */
  internal?: { jobId: string; customerId: string };
  /** Deposit due for this booking (phase 7); the link also goes out by e-mail/SMS. */
  deposit?: { amountCents: number; payUrl: string } | null;
};

/**
 * 'instant' workshops: book the slot right away (mechanic + bay reserved),
 * keep a booking_requests row as the channel record.
 * 'request' workshops: only check the slot is free and file a request for
 * staff to accept.
 * Throws ApiError 409 with alternatives if the slot is gone.
 */
export async function createPublicBooking(
  db: Db,
  workshop: typeof workshops.$inferSelect,
  input: PublicBookingInput,
  now = new Date()
): Promise<PublicBookingResult> {
  const catalog = await loadServices(db, workshop.id, { ids: input.serviceIds });
  if (catalog.length !== input.serviceIds.length) {
    throw new ApiError(422, "unknown_service", new UnknownServiceError().message);
  }
  const req = computeRequirements(catalog);
  const startsAt = new Date(input.startsAt);
  const local = utcToZoned(startsAt, workshop.timezone);
  const primary = catalog[0];
  const endsAt = new Date(startsAt.getTime() + req.durationMinutes * 60_000);

  const requestRow = {
    workshopId: workshop.id,
    serviceId: primary.id,
    customerName: input.customer.name,
    phone: input.customer.phone,
    email: input.customer.email ?? null,
    preferredLanguage: input.preferredLanguage,
    vehicleMake: input.vehicle.make,
    vehicleModel: input.vehicle.model,
    licensePlate: input.vehicle.licensePlate.toUpperCase(),
    vehicleHsn: input.vehicle.hsn ?? null,
    vehicleTsn: input.vehicle.tsn?.toUpperCase() ?? null,
    mileageKm: input.vehicle.mileageKm ?? null,
    serviceType: primary.slug,
    requestedDate: local.date,
    requestedSlot: local.time,
    startsAt,
    durationMinutes: req.durationMinutes,
    note: input.notes ?? null,
    source: input.source,
  };
  const result = (requestId: string, status: PublicBookingResult["status"]): PublicBookingResult => ({
    status,
    requestId,
    date: local.date,
    time: local.time,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    services: catalog.map((s) => ({ nameDe: s.nameDe, nameEn: s.nameEn })),
  });

  if (workshop.bookingMode === "request") {
    const ctx = await loadSchedulingContext(db, workshop.id, local.date, local.date);
    if (!findSlotAt(ctx, req, startsAt, now)) throw await slotTaken(db, workshop, input, local.date, now);
    const [row] = await db
      .insert(bookingRequests)
      .values({ ...requestRow, status: "neu" })
      .returning({ id: bookingRequests.id });
    return result(row.id, "requested");
  }

  try {
    const booked = await bookAppointment(
      db,
      {
        workshopId: workshop.id,
        serviceIds: input.serviceIds,
        startsAt,
        customer: { ...input.customer, preferredLanguage: input.preferredLanguage },
        vehicle: input.vehicle,
        notes: input.notes,
        source: input.source,
        createdByAi: input.source === "ai_chat" || input.source === "phone",
        actor: "public",
        consents: [
          ...(input.consents.reminders.length
            ? [{ channels: input.consents.reminders, purpose: "transactional" as const, version: CONSENT_VERSION }]
            : []),
          ...(input.consents.marketing.length
            ? [{ channels: input.consents.marketing, purpose: "marketing" as const, version: CONSENT_VERSION }]
            : []),
        ],
      },
      now
    );
    const [row] = await db
      .insert(bookingRequests)
      .values({
        ...requestRow,
        status: "gebucht",
        jobId: booked.jobId,
        customerId: booked.customerId,
        vehicleId: booked.vehicleId,
      })
      .returning({ id: bookingRequests.id });
    if (input.documentScanId) {
      await confirmScan(db, workshop.id, input.documentScanId, {
        confirmed: {
          licensePlate: input.vehicle.licensePlate.toUpperCase(),
          make: input.vehicle.make,
          model: input.vehicle.model,
          hsn: input.vehicle.hsn ?? null,
          tsn: input.vehicle.tsn?.toUpperCase() ?? null,
        },
        vehicleId: booked.vehicleId,
        customerId: booked.customerId,
      }).catch((err) => console.error("[booking] scan link failed", err));
    }
    const deposit = await requireDepositFor(db, workshop, await featuresOf(db, workshop), booked.jobId).catch((err) => {
      console.error("[booking] deposit failed", err);
      return null;
    });
    return {
      ...result(row.id, "booked"),
      deposit,
      endsAt: booked.endsAt.toISOString(),
      internal: { jobId: booked.jobId, customerId: booked.customerId },
    };
  } catch (err) {
    if (err instanceof SlotUnavailableError) throw await slotTaken(db, workshop, input, local.date, now);
    throw err;
  }
}

/** 409 with the next three free starts so the customer can pick again. */
async function slotTaken(
  db: Db,
  workshop: typeof workshops.$inferSelect,
  input: PublicBookingInput,
  fromDate: string,
  now: Date
): Promise<ApiError> {
  const catalog = await loadServices(db, workshop.id, { ids: input.serviceIds });
  const toDate = addDays(fromDate, 14);
  const ctx = await loadSchedulingContext(db, workshop.id, fromDate, toDate);
  const alternatives = findFreeSlots(ctx, computeRequirements(catalog), {
    from: fromDate,
    to: toDate,
    now,
    limit: 3,
  }).map((s) => ({ date: s.date, time: s.time, startsAt: s.startsAt.toISOString() }));
  return new ApiError(409, "slot_unavailable", new SlotUnavailableError().message, { alternatives });
}
