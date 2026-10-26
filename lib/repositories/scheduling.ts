import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { jobServices } from "@/lib/db/schema";
import { findFreeSlots, findSlotAt } from "@/lib/scheduling/engine";
import { loadSchedulingContext, loadServices } from "@/lib/scheduling/context";
import { computeRequirements } from "@/lib/scheduling/requirements";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import type { FreeSlot, SchedulingContext } from "@/lib/scheduling/types";
import type { Job, SlotSuggestion } from "./types";
import { getCurrentWorkshop } from "./workshops";

/** Staff may book right away and far ahead; online rules don't apply. */
function asStaff(ctx: SchedulingContext): SchedulingContext {
  return { ...ctx, minLeadMinutes: 0, bookingHorizonDays: 365 };
}

function toSuggestion(slot: FreeSlot): SlotSuggestion {
  return {
    date: slot.date,
    time: slot.time,
    startsAt: slot.startsAt.toISOString(),
    mechanicIds: [...new Set(slot.options.map((o) => o.mechanicId))],
  };
}

async function requirementsFor(serviceIds: string[]) {
  const { db, workshopId } = await getStaffScope();
  const catalog = await loadServices(db, workshopId, { ids: serviceIds });
  if (catalog.length === 0) return null;
  return computeRequirements(catalog);
}

/** Free starts on one day for the given services (new-job dialog). */
export async function getFreeSlotsForDay(
  serviceIds: string[],
  date: string
): Promise<SlotSuggestion[]> {
  const req = await requirementsFor(serviceIds);
  if (!req) return [];
  const { db, workshopId } = await getStaffScope();
  const ctx = asStaff(await loadSchedulingContext(db, workshopId, date, date));
  return findFreeSlots(ctx, req, { from: date, to: date, now: new Date() }).map(
    toSuggestion
  );
}

/** The next `limit` free starts from `fromDate` on (alternatives for a taken request). */
export async function getNextFreeSlots(
  serviceIds: string[],
  fromDate: string,
  limit = 3,
  days = 14
): Promise<SlotSuggestion[]> {
  const req = await requirementsFor(serviceIds);
  if (!req) return [];
  const { db, workshopId } = await getStaffScope();
  const toDate = addDays(fromDate, days);
  const ctx = asStaff(await loadSchedulingContext(db, workshopId, fromDate, toDate));
  return findFreeSlots(ctx, req, {
    from: fromDate,
    to: toDate,
    now: new Date(),
    limit,
  }).map(toSuggestion);
}

/** Whether `startsAt` is still free for the given services. */
export async function isSlotFree(
  serviceIds: string[],
  startsAt: Date
): Promise<boolean> {
  const req = await requirementsFor(serviceIds);
  if (!req) return false;
  const { db, workshopId } = await getStaffScope();
  const { timezone } = await getCurrentWorkshop();
  const { date } = utcToZoned(startsAt, timezone);
  const ctx = asStaff(
    await loadSchedulingContext(db, workshopId, addDays(date, -1), addDays(date, 1))
  );
  return !!findSlotAt(ctx, req, startsAt, new Date());
}

/**
 * Best free, qualified mechanic for each unassigned job at its current
 * time (workload view's one-click assign). The job's own bay booking is
 * ignored so it doesn't block itself.
 */
export async function suggestMechanics(
  unassigned: Job[]
): Promise<Record<string, string | null>> {
  if (unassigned.length === 0) return {};
  const { db, workshopId } = await getStaffScope();
  const dates = unassigned.map((j) => j.date).sort();
  const ctx = asStaff(
    await loadSchedulingContext(db, workshopId, dates[0], dates[dates.length - 1])
  );
  const links = await db
    .select({ jobId: jobServices.jobId, serviceId: jobServices.serviceId })
    .from(jobServices)
    .where(
      and(
        eq(jobServices.workshopId, workshopId),
        inArray(jobServices.jobId, unassigned.map((j) => j.id))
      )
    );

  const result: Record<string, string | null> = {};
  for (const job of unassigned) {
    const serviceIds = links.filter((l) => l.jobId === job.id).map((l) => l.serviceId);
    const catalog = serviceIds.length
      ? await loadServices(db, workshopId, { ids: serviceIds })
      : await loadServices(db, workshopId, { slugs: [job.serviceType] });
    if (catalog.length === 0) {
      result[job.id] = null;
      continue;
    }
    const req = computeRequirements(catalog);
    const jobCtx = { ...ctx, busy: ctx.busy.filter((b) => b.jobId !== job.id) };
    // Only the mechanic is being assigned; the bay is already settled.
    const slot = findSlotAt(jobCtx, { ...req, bayType: null }, new Date(job.startsAt), new Date(0));
    result[job.id] = slot?.options[0]?.mechanicId ?? null;
  }
  return result;
}
