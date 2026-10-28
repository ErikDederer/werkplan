import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db, Tx } from "@/lib/db/client";
import {
  communicationConsents,
  customers,
  jobServices,
  jobs,
  vehicles,
  type JobSource,
} from "@/lib/db/schema";
import { isBookingConflict } from "@/lib/db/errors";
import { formatLicensePlate, normalizePhone, plateKey } from "@/lib/domain/contact";
import { findSlotAt } from "./engine";
import { loadSchedulingContext, loadServices } from "./context";
import { computeRequirements } from "./requirements";
import { addDays, utcToZoned } from "./time";

export class SlotUnavailableError extends Error {
  constructor() {
    super("Dieser Termin ist leider nicht mehr frei.");
    this.name = "SlotUnavailableError";
  }
}

export class UnknownServiceError extends Error {
  constructor() {
    super("Unbekannte oder inaktive Leistung.");
    this.name = "UnknownServiceError";
  }
}

export type ConsentChannel = "email" | "sms" | "whatsapp";

export type BookingInput = {
  workshopId: string;
  serviceIds: string[];
  startsAt: Date;
  customer: {
    name: string;
    phone: string;
    email?: string | null;
    preferredLanguage?: string;
  };
  vehicle: {
    licensePlate: string;
    make: string;
    model: string;
    hsn?: string | null;
    tsn?: string | null;
    vin?: string | null;
    modelYear?: number | null;
    mileageKm?: number | null;
  };
  notes?: string | null;
  source: JobSource;
  createdByAi?: boolean;
  /**
   * 'staff' skips lead time and horizon (a Meister may squeeze a walk-in
   * in right now); 'public' enforces the workshop's online rules.
   */
  actor: "staff" | "public";
  /** Staff picked a mechanic explicitly; otherwise the engine chooses. */
  mechanicId?: string | null;
  /** Reminder/marketing opt-ins collected with this booking. */
  consents?: {
    channels: ConsentChannel[];
    purpose: "transactional" | "marketing";
    version: string;
  }[];
};

export type BookingResult = {
  jobId: string;
  customerId: string;
  vehicleId: string;
  startsAt: Date;
  endsAt: Date;
  mechanicId: string;
  bayId: string | null;
  date: string;
  time: string;
};

/**
 * Books a job at an exact start time.
 *
 * 1. Re-validates the slot with the engine (hours, shifts, absences, …).
 * 2. In one transaction: finds or creates the customer and vehicle, then
 *    tries the engine's mechanic/bay options in order, each in its own
 *    savepoint. If a concurrent booking grabbed that combination, the
 *    exclusion constraint raises 23P01 and the next option is tried.
 * 3. No option left → SlotUnavailableError (the caller offers new slots).
 */
export async function bookAppointment(
  db: Db,
  input: BookingInput,
  now: Date = new Date()
): Promise<BookingResult> {
  const catalog = await loadServices(db, input.workshopId, { ids: input.serviceIds });
  if (catalog.length !== input.serviceIds.length) throw new UnknownServiceError();
  const req = computeRequirements(catalog);

  // ±1 day around the UTC date covers the workshop-local date in any
  // timezone without loading the workshop first.
  const utcDate = utcToZoned(input.startsAt, "UTC").date;
  const ctx = await loadSchedulingContext(
    db,
    input.workshopId,
    addDays(utcDate, -1),
    addDays(utcDate, 1)
  );
  if (input.actor === "staff") {
    ctx.minLeadMinutes = 0;
    ctx.bookingHorizonDays = 365;
  }
  const slot = findSlotAt(ctx, req, input.startsAt, now, input.mechanicId);
  if (!slot) throw new SlotUnavailableError();
  const local = utcToZoned(input.startsAt, ctx.timezone);
  const primary = catalog[0];
  const label =
    catalog.length === 1
      ? primary.nameDe
      : `${primary.nameDe} + ${catalog.length - 1} weitere`;

  return db.transaction(async (tx) => {
    const customerId = await findOrCreateCustomer(tx, input);
    const vehicleId = await findOrCreateVehicle(tx, input, customerId);
    if (input.consents?.length) {
      await recordConsents(tx, input, customerId);
    }

    for (const option of slot.options) {
      try {
        const [job] = await tx.transaction(async (sp) =>
          sp
            .insert(jobs)
            .values({
              workshopId: input.workshopId,
              customerId,
              vehicleId,
              bayId: option.bayId,
              mechanicId: option.mechanicId,
              customerName: input.customer.name.trim(),
              customerPhone: input.customer.phone.trim(),
              vehicleMake: input.vehicle.make.trim(),
              vehicleModel: input.vehicle.model.trim(),
              licensePlate: formatLicensePlate(input.vehicle.licensePlate),
              vehicleHsn: input.vehicle.hsn ?? null,
              vehicleTsn: input.vehicle.tsn ?? null,
              mileageKm: input.vehicle.mileageKm ?? null,
              serviceType: primary.slug,
              serviceLabel: label,
              date: local.date,
              slot: local.time,
              startsAt: input.startsAt,
              durationMinutes: req.durationMinutes,
              bufferMinutes: req.bufferMinutes,
              source: input.source,
              createdByAi: input.createdByAi ?? false,
              notes: input.notes?.trim() || null,
            })
            .returning({ id: jobs.id, endsAt: jobs.endsAt })
        );

        await tx.insert(jobServices).values(
          catalog.map((s, position) => ({
            jobId: job.id,
            serviceId: s.id,
            workshopId: input.workshopId,
            durationMinutes: s.durationMinutes,
            priceMinCents: s.priceMinCents,
            priceMaxCents: s.priceMaxCents,
            position,
          }))
        );

        return {
          jobId: job.id,
          customerId,
          vehicleId,
          startsAt: input.startsAt,
          endsAt: job.endsAt,
          mechanicId: option.mechanicId,
          bayId: option.bayId,
          date: local.date,
          time: local.time,
        };
      } catch (err) {
        // Taken meanwhile (or lost an overlap deadlock): try the next option.
        if (isBookingConflict(err)) continue;
        throw err;
      }
    }
    throw new SlotUnavailableError();
  });
}

async function findOrCreateCustomer(tx: Tx, input: BookingInput): Promise<string> {
  const phone = normalizePhone(input.customer.phone);
  const email = input.customer.email?.trim().toLowerCase() || null;
  const [existing] = await tx
    .select({ id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.workshopId, input.workshopId),
        email
          ? sql`(regexp_replace(${customers.phone}, '[^0-9+]', '', 'g') = ${phone} or lower(${customers.email}) = ${email})`
          : sql`regexp_replace(${customers.phone}, '[^0-9+]', '', 'g') = ${phone}`
      )
    )
    .limit(1);

  if (existing) {
    await tx
      .update(customers)
      .set({
        ...(email ? { email } : {}),
        ...(input.customer.preferredLanguage
          ? { preferredLanguage: input.customer.preferredLanguage }
          : {}),
      })
      .where(eq(customers.id, existing.id));
    return existing.id;
  }

  const [created] = await tx
    .insert(customers)
    .values({
      workshopId: input.workshopId,
      name: input.customer.name.trim(),
      phone,
      email,
      preferredLanguage: input.customer.preferredLanguage ?? "de",
    })
    .returning({ id: customers.id });
  return created.id;
}

async function findOrCreateVehicle(
  tx: Tx,
  input: BookingInput,
  customerId: string
): Promise<string> {
  const v = input.vehicle;
  const [existing] = await tx
    .select({ id: vehicles.id })
    .from(vehicles)
    .where(
      and(
        eq(vehicles.workshopId, input.workshopId),
        sql`upper(regexp_replace(coalesce(${vehicles.licensePlate}, ''), '[^A-Za-z0-9ÄÖÜäöü]', '', 'g')) = ${plateKey(v.licensePlate)}`
      )
    )
    .limit(1);

  const details = {
    ...(v.hsn ? { hsn: v.hsn } : {}),
    ...(v.tsn ? { tsn: v.tsn } : {}),
    ...(v.vin ? { vin: v.vin } : {}),
    ...(v.modelYear ? { modelYear: v.modelYear } : {}),
    ...(v.mileageKm != null ? { mileageKm: v.mileageKm } : {}),
  };

  if (existing) {
    await tx
      .update(vehicles)
      .set({ customerId, ...details })
      .where(eq(vehicles.id, existing.id));
    return existing.id;
  }

  const [created] = await tx
    .insert(vehicles)
    .values({
      workshopId: input.workshopId,
      customerId,
      licensePlate: formatLicensePlate(v.licensePlate),
      make: v.make.trim(),
      model: v.model.trim(),
      ...details,
    })
    .returning({ id: vehicles.id });
  return created.id;
}

const CONSENT_SOURCE: Record<JobSource, "website" | "ai_chat" | "phone" | "werkplan" | "mobile"> = {
  website: "website",
  ai_chat: "ai_chat",
  phone: "phone",
  manual: "werkplan",
  mobile: "mobile",
};

/** Adds opt-ins that aren't already active (one active row per channel + purpose). */
async function recordConsents(tx: Tx, input: BookingInput, customerId: string) {
  for (const consent of input.consents ?? []) {
    for (const channel of consent.channels) {
      const [active] = await tx
        .select({ id: communicationConsents.id })
        .from(communicationConsents)
        .where(
          and(
            eq(communicationConsents.customerId, customerId),
            eq(communicationConsents.channel, channel),
            eq(communicationConsents.purpose, consent.purpose),
            isNull(communicationConsents.revokedAt)
          )
        );
      // A fresh opt-in lifts an earlier one-click unsubscribe for that channel.
      await tx
        .update(customers)
        .set({ optedOutChannels: sql`array_remove(${customers.optedOutChannels}, ${channel})` })
        .where(eq(customers.id, customerId));
      if (active) continue;
      await tx.insert(communicationConsents).values({
        workshopId: input.workshopId,
        customerId,
        channel,
        purpose: consent.purpose,
        source: CONSENT_SOURCE[input.source],
        consentVersion: consent.version,
      });
    }
  }
}

export class JobNotMovableError extends Error {
  constructor() {
    super("Dieser Termin kann nicht mehr verschoben werden.");
    this.name = "JobNotMovableError";
  }
}

/**
 * Moves an existing job to a new start, re-checked by the engine against
 * everything except the job itself. Keeps the current mechanic if they're
 * free, otherwise takes the next option; same savepoint/retry logic as
 * bookAppointment. Date/slot mirrors and customer notifications follow
 * from the starts_at change (triggers).
 */
export async function moveAppointment(
  db: Db,
  input: { workshopId: string; jobId: string; startsAt: Date; actor: "staff" | "public" },
  now: Date = new Date()
): Promise<{ startsAt: Date; date: string; time: string; mechanicId: string; bayId: string | null }> {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, input.jobId), eq(jobs.workshopId, input.workshopId)));
  if (!job || job.status === "storniert" || job.status === "fertig" || job.status === "abgeholt") {
    throw new JobNotMovableError();
  }
  const serviceIds = (
    await db.select({ id: jobServices.serviceId }).from(jobServices).where(eq(jobServices.jobId, job.id))
  ).map((r) => r.id);
  const catalog = await loadServices(db, input.workshopId, { ids: serviceIds });
  if (catalog.length === 0 || catalog.length !== serviceIds.length) throw new UnknownServiceError();
  const req = computeRequirements(catalog);

  const utcDate = utcToZoned(input.startsAt, "UTC").date;
  const ctx = await loadSchedulingContext(db, input.workshopId, addDays(utcDate, -1), addDays(utcDate, 1));
  ctx.busy = ctx.busy.filter((b) => b.jobId !== job.id);
  if (input.actor === "staff") {
    ctx.minLeadMinutes = 0;
    ctx.bookingHorizonDays = 365;
  }
  const slot = findSlotAt(ctx, req, input.startsAt, now);
  if (!slot) throw new SlotUnavailableError();
  const options = [...slot.options].sort(
    (a, b) => Number(b.mechanicId === job.mechanicId) - Number(a.mechanicId === job.mechanicId)
  );

  return db.transaction(async (tx) => {
    for (const option of options) {
      try {
        await tx.transaction(async (sp) =>
          sp
            .update(jobs)
            .set({ startsAt: input.startsAt, mechanicId: option.mechanicId, bayId: option.bayId })
            .where(eq(jobs.id, job.id))
        );
        return { startsAt: input.startsAt, date: slot.date, time: slot.time, ...option };
      } catch (err) {
        if (isBookingConflict(err)) continue;
        throw err;
      }
    }
    throw new SlotUnavailableError();
  });
}
