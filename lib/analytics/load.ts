import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { bays, inspectionFindings, jobs, mechanicShifts, mechanics, workshopHours, workshops } from "@/lib/db/schema";
import { computeAnalytics, type Analytics } from "./compute";

/** Loads one workshop's rows for a local date range and computes the figures. */
export async function loadAnalytics(db: Db, workshopId: string, from: string, to: string): Promise<Analytics> {
  const [workshop] = await db.select({ timezone: workshops.timezone }).from(workshops).where(eq(workshops.id, workshopId));
  const [jobRows, mechRows, shiftRows, bayRows, hourRows, findingRows] = await Promise.all([
    db
      .select({
        startsAt: jobs.startsAt,
        durationMinutes: jobs.durationMinutes,
        mechanicId: jobs.mechanicId,
        bayId: jobs.bayId,
        status: jobs.status,
        source: jobs.source,
        noShowAt: jobs.noShowAt,
        category: sql<string | null>`(select s.category from job_services js join services s on s.id = js.service_id where js.job_id = "jobs"."id" order by js.position limit 1)`,
        revenue: sql<number>`coalesce((select sum(js.price_min_cents) from job_services js where js.job_id = "jobs"."id"), 0)::int`,
      })
      .from(jobs)
      .where(and(eq(jobs.workshopId, workshopId), gte(jobs.date, from), lte(jobs.date, to))),
    db.select({ id: mechanics.id, name: mechanics.name }).from(mechanics).where(and(eq(mechanics.workshopId, workshopId), eq(mechanics.active, true))),
    db.select().from(mechanicShifts).where(eq(mechanicShifts.workshopId, workshopId)),
    db.select({ id: bays.id, name: bays.name }).from(bays).where(and(eq(bays.workshopId, workshopId), eq(bays.active, true))).orderBy(bays.sortOrder),
    db.select().from(workshopHours).where(eq(workshopHours.workshopId, workshopId)),
    db
      .select({ status: inspectionFindings.status, urgency: inspectionFindings.urgency, priceMinCents: inspectionFindings.priceMinCents })
      .from(inspectionFindings)
      .innerJoin(jobs, eq(jobs.id, inspectionFindings.jobId))
      .where(and(eq(inspectionFindings.workshopId, workshopId), gte(jobs.date, from), lte(jobs.date, to))),
  ]);
  return computeAnalytics({
    from,
    to,
    timezone: workshop?.timezone ?? "Europe/Berlin",
    jobs: jobRows.map((j) => ({
      startsAt: j.startsAt,
      durationMinutes: j.durationMinutes,
      mechanicId: j.mechanicId,
      bayId: j.bayId,
      status: j.status,
      source: j.source,
      noShow: j.noShowAt !== null,
      category: j.category,
      revenueMinCents: Number(j.revenue),
    })),
    mechanics: mechRows.map((m) => ({
      ...m,
      shifts: shiftRows.filter((s) => s.mechanicId === m.id).map((s) => ({ weekday: s.weekday, start: s.startTime, end: s.endTime })),
    })),
    bays: bayRows,
    hours: hourRows.map((h) => ({ weekday: h.weekday, open: h.openTime, close: h.closeTime })),
    findings: findingRows,
  });
}
