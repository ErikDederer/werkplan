import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { customers, jobServices, jobs, services, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { loadSchedulingContext, loadServices } from "@/lib/scheduling/context";
import { findFreeSlots } from "@/lib/scheduling/engine";
import { computeRequirements } from "@/lib/scheduling/requirements";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import { JobNotMovableError, moveAppointment, SlotUnavailableError } from "@/lib/scheduling/booking";
import { verifyLinkToken } from "./links";

/**
 * What a customer can do with the link from their confirmation/reminder:
 * see the appointment, confirm it, cancel or move it within the
 * workshop's free-cancellation window. The token is the only credential.
 */

export type AppointmentView = {
  jobId: string;
  workshopId: string;
  workshop: { name: string; phone: string | null; street: string | null; city: string | null; postalCode: string | null; timezone: string };
  customerName: string;
  /** "de" or "en" – customer pages exist in these two languages. */
  language: "de" | "en";
  startsAt: Date;
  date: string;
  time: string;
  vehicle: string;
  licensePlate: string;
  services: string[];
  state: "upcoming" | "cancelled" | "past" | "done";
  confirmedAt: Date | null;
  freeCancellationHours: number;
  /** Cancel/move still allowed online. */
  changeable: boolean;
};

export async function loadAppointment(db: Db, token: string, now = new Date()): Promise<AppointmentView | null> {
  const link = verifyLinkToken(token, "appointment", now);
  if (!link) return null;
  const [row] = await db
    .select({ job: jobs, workshop: workshops, language: customers.preferredLanguage })
    .from(jobs)
    .innerJoin(workshops, eq(workshops.id, jobs.workshopId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .where(eq(jobs.id, link.id));
  if (!row) return null;
  const { job, workshop } = row;
  const settings = parseWorkshopSettings(workshop.settings);
  const freeCancellationHours = settings.cancellationPolicy?.freeCancellationHours ?? 24;
  const lang = row.language === "de" ? "de" : row.language === "en" ? "en" : "en";

  const names = await db
    .select({ de: services.nameDe, en: services.nameEn })
    .from(jobServices)
    .innerJoin(services, eq(services.id, jobServices.serviceId))
    .where(eq(jobServices.jobId, job.id))
    .orderBy(jobServices.position);

  const state: AppointmentView["state"] =
    job.status === "storniert" ? "cancelled"
    : job.status === "fertig" || job.status === "abgeholt" ? "done"
    : job.startsAt <= now ? "past"
    : "upcoming";

  return {
    jobId: job.id,
    workshopId: job.workshopId,
    workshop: {
      name: workshop.name, phone: workshop.phone, street: workshop.street,
      city: workshop.city, postalCode: workshop.postalCode, timezone: workshop.timezone,
    },
    customerName: job.customerName,
    language: lang,
    startsAt: job.startsAt,
    date: job.date,
    time: job.slot,
    vehicle: `${job.vehicleMake} ${job.vehicleModel}`,
    licensePlate: job.licensePlate,
    services: names.length ? names.map((n) => (lang === "de" ? n.de : n.en)) : [job.serviceLabel],
    state,
    confirmedAt: job.customerConfirmedAt,
    freeCancellationHours,
    changeable:
      state === "upcoming" &&
      job.checkedInAt === null &&
      job.startsAt.getTime() - now.getTime() >= freeCancellationHours * 3_600_000,
  };
}

export type AppointmentActionResult =
  | { ok: true }
  | { ok: false; reason: "invalid" | "not_changeable" | "slot_taken" };

export async function confirmAppointment(db: Db, token: string, now = new Date()): Promise<AppointmentActionResult> {
  const view = await loadAppointment(db, token, now);
  if (!view || view.state !== "upcoming") return { ok: false, reason: "invalid" };
  await db
    .update(jobs)
    .set({ customerConfirmedAt: now })
    .where(and(eq(jobs.id, view.jobId), isNull(jobs.customerConfirmedAt)));
  return { ok: true };
}

export async function cancelAppointment(db: Db, token: string, now = new Date()): Promise<AppointmentActionResult> {
  const view = await loadAppointment(db, token, now);
  if (!view) return { ok: false, reason: "invalid" };
  if (!view.changeable) return { ok: false, reason: "not_changeable" };
  const note = `[Kunde] Online abgesagt am ${utcToZoned(now, view.workshop.timezone).date}.`;
  await db
    .update(jobs)
    .set({ status: "storniert", notes: sql`concat_ws(E'\n', ${jobs.notes}, ${note}::text)` })
    .where(eq(jobs.id, view.jobId));
  return { ok: true };
}

/** Free alternatives for the next two weeks (same services, same rules as online booking). */
export async function rescheduleOptions(db: Db, token: string, now = new Date()) {
  const view = await loadAppointment(db, token, now);
  if (!view?.changeable) return null;
  const [job] = await db.select().from(jobs).where(eq(jobs.id, view.jobId));
  const ids = (await db.select({ id: jobServices.serviceId }).from(jobServices).where(eq(jobServices.jobId, job.id))).map((r) => r.id);
  const catalog = await loadServices(db, job.workshopId, { ids });
  if (catalog.length === 0) return null;
  const from = utcToZoned(now, view.workshop.timezone).date;
  const to = addDays(from, 14);
  const ctx = await loadSchedulingContext(db, job.workshopId, from, to);
  ctx.busy = ctx.busy.filter((b) => b.jobId !== job.id);
  const slots = findFreeSlots(ctx, computeRequirements(catalog), { from, to, now, limit: 60 }).filter(
    (s) => s.startsAt.getTime() !== job.startsAt.getTime()
  );
  return { view, slots: slots.map((s) => ({ date: s.date, time: s.time, startsAt: s.startsAt.toISOString() })) };
}

export async function rescheduleAppointment(
  db: Db,
  token: string,
  startsAt: Date,
  now = new Date()
): Promise<AppointmentActionResult> {
  const view = await loadAppointment(db, token, now);
  if (!view) return { ok: false, reason: "invalid" };
  if (!view.changeable) return { ok: false, reason: "not_changeable" };
  try {
    await moveAppointment(db, { workshopId: view.workshopId, jobId: view.jobId, startsAt, actor: "public" }, now);
    return { ok: true };
  } catch (err) {
    if (err instanceof SlotUnavailableError) return { ok: false, reason: "slot_taken" };
    if (err instanceof JobNotMovableError) return { ok: false, reason: "not_changeable" };
    throw err;
  }
}
