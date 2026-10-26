import "server-only";
import { and, asc, eq, gt, inArray, lt, lte, gte, ne } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  bays,
  jobs,
  mechanicAbsences,
  mechanicShifts,
  mechanics,
  services,
  workshopClosures,
  workshopHours,
  workshops,
} from "@/lib/db/schema";
import { addDays, zonedToUtc } from "./time";
import type { ServiceRequirement } from "./requirements";
import type { SchedulingContext } from "./types";

/**
 * Loads one workshop's scheduling data for [fromDate, toDate] (workshop-
 * local, inclusive). Takes an explicit db + workshopId instead of the
 * staff session so the public booking API and the AI tools share it.
 */
export async function loadSchedulingContext(
  db: Db,
  workshopId: string,
  fromDate: string,
  toDate: string
): Promise<SchedulingContext> {
  const [workshop] = await db
    .select()
    .from(workshops)
    .where(eq(workshops.id, workshopId));
  if (!workshop) throw new Error("Werkstatt nicht gefunden.");

  const rangeStart = zonedToUtc(fromDate, "00:00", workshop.timezone);
  const rangeEnd = zonedToUtc(addDays(toDate, 1), "00:00", workshop.timezone);

  const [hours, closures, mechanicRows, shifts, absences, bayRows, busy] =
    await Promise.all([
      db
        .select()
        .from(workshopHours)
        .where(eq(workshopHours.workshopId, workshopId)),
      db
        .select()
        .from(workshopClosures)
        .where(
          and(
            eq(workshopClosures.workshopId, workshopId),
            lte(workshopClosures.startsOn, toDate),
            gte(workshopClosures.endsOn, fromDate)
          )
        ),
      db
        .select({ id: mechanics.id, skills: mechanics.skills })
        .from(mechanics)
        .where(and(eq(mechanics.workshopId, workshopId), eq(mechanics.active, true))),
      db
        .select()
        .from(mechanicShifts)
        .where(eq(mechanicShifts.workshopId, workshopId)),
      db
        .select()
        .from(mechanicAbsences)
        .where(
          and(
            eq(mechanicAbsences.workshopId, workshopId),
            lte(mechanicAbsences.startsOn, toDate),
            gte(mechanicAbsences.endsOn, fromDate)
          )
        ),
      db
        .select({ id: bays.id, bayType: bays.bayType })
        .from(bays)
        .where(and(eq(bays.workshopId, workshopId), eq(bays.active, true)))
        .orderBy(asc(bays.sortOrder)),
      db
        .select({
          jobId: jobs.id,
          mechanicId: jobs.mechanicId,
          bayId: jobs.bayId,
          start: jobs.startsAt,
          end: jobs.blockedUntil,
        })
        .from(jobs)
        .where(
          and(
            eq(jobs.workshopId, workshopId),
            ne(jobs.status, "storniert"),
            lt(jobs.startsAt, rangeEnd),
            gt(jobs.blockedUntil, rangeStart)
          )
        ),
    ]);

  return {
    timezone: workshop.timezone,
    slotStepMinutes: workshop.slotStepMinutes,
    minLeadMinutes: workshop.minLeadMinutes,
    bookingHorizonDays: workshop.bookingHorizonDays,
    openingHours: hours.map((h) => ({
      weekday: h.weekday,
      start: h.openTime,
      end: h.closeTime,
    })),
    closures: closures.map((c) => ({ startsOn: c.startsOn, endsOn: c.endsOn })),
    mechanics: mechanicRows,
    shifts: shifts.map((s) => ({
      mechanicId: s.mechanicId,
      weekday: s.weekday,
      start: s.startTime,
      end: s.endTime,
    })),
    absences: absences.map((a) => ({
      mechanicId: a.mechanicId,
      startsOn: a.startsOn,
      endsOn: a.endsOn,
    })),
    bays: bayRows,
    busy,
  };
}

export type CatalogService = ServiceRequirement & {
  slug: string;
  nameDe: string;
  nameEn: string;
  priceMinCents: number;
  priceMaxCents: number | null;
};

/** Active catalog services by id or slug, in the order requested. */
export async function loadServices(
  db: Db,
  workshopId: string,
  ref: { ids?: string[]; slugs?: string[] }
): Promise<CatalogService[]> {
  const keys = ref.ids ?? ref.slugs ?? [];
  if (keys.length === 0) return [];
  const column = ref.ids ? services.id : services.slug;
  const rows = await db
    .select()
    .from(services)
    .where(
      and(
        eq(services.workshopId, workshopId),
        eq(services.active, true),
        inArray(column, keys)
      )
    );
  const byKey = new Map(rows.map((r) => [ref.ids ? r.id : r.slug, r]));
  return keys
    .map((k) => byKey.get(k))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      nameDe: r.nameDe,
      nameEn: r.nameEn,
      durationMinutes: r.durationMinutes,
      bufferMinutes: r.bufferMinutes,
      requiredBayType: r.requiredBayType,
      requiredSkill: r.requiredSkill,
      priceMinCents: r.priceMinCents,
      priceMaxCents: r.priceMaxCents,
    }));
}
