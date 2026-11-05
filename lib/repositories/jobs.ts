import "server-only";
import { and, asc, eq, gte, ilike, inArray, lt, ne, or, sql } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { jobParts, jobs } from "@/lib/db/schema";
import { addDaysISO } from "@/lib/domain/calendar";
import { zonedToUtc } from "@/lib/scheduling/time";
import { getCurrentWorkshop } from "./workshops";
import type {
  Job,
  JobPart,
  JobStatus,
  JobWithParts,
  NewJobInput,
  PartStatus,
} from "./types";

export function toJob(row: typeof jobs.$inferSelect): Job {
  return {
    id: row.id,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    vehicleMake: row.vehicleMake,
    vehicleModel: row.vehicleModel,
    licensePlate: row.licensePlate,
    vehicleHsn: row.vehicleHsn,
    vehicleTsn: row.vehicleTsn,
    mileageKm: row.mileageKm,
    serviceType: row.serviceType,
    serviceLabel: row.serviceLabel,
    date: row.date,
    slot: row.slot,
    durationMinutes: row.durationMinutes,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status,
    mechanicId: row.mechanicId,
    bayId: row.bayId,
    customerId: row.customerId,
    vehicleId: row.vehicleId,
    source: row.source,
    createdByAi: row.createdByAi,
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    customerConfirmedAt: row.customerConfirmedAt?.toISOString() ?? null,
    noShowAt: row.noShowAt?.toISOString() ?? null,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPart(row: typeof jobParts.$inferSelect): JobPart {
  return {
    id: row.id,
    jobId: row.jobId,
    name: row.name,
    status: row.status,
    etaDate: row.etaDate,
  };
}

async function attachParts(jobRows: Job[]): Promise<JobWithParts[]> {
  if (jobRows.length === 0) return [];
  const { db } = await getStaffScope();
  const ids = jobRows.map((j) => j.id);
  const parts = await db
    .select()
    .from(jobParts)
    .where(inArray(jobParts.jobId, ids));

  const byJob = new Map<string, JobPart[]>();
  for (const p of parts) {
    const part = toPart(p);
    const list = byJob.get(part.jobId) ?? [];
    list.push(part);
    byJob.set(part.jobId, list);
  }

  return jobRows.map((j) => ({ ...j, parts: byJob.get(j.id) ?? [] }));
}

/** Calendar/workload view: cancelled jobs no longer occupy the schedule. */
export async function listJobsInRange(
  startDate: string,
  endDateExclusive: string
): Promise<JobWithParts[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.workshopId, workshopId),
        gte(jobs.date, startDate),
        lt(jobs.date, endDateExclusive),
        ne(jobs.status, "storniert")
      )
    )
    .orderBy(asc(jobs.startsAt));
  return attachParts(rows.map(toJob));
}

export type JobFilters = {
  search?: string;
  status?: JobStatus;
  mechanicId?: string | "unassigned";
  partsMissing?: boolean;
};

export async function listAllJobs(
  filters: JobFilters = {}
): Promise<JobWithParts[]> {
  const { db, workshopId } = await getStaffScope();
  const conditions = [eq(jobs.workshopId, workshopId)];
  if (filters.search) {
    const q = `%${filters.search}%`;
    conditions.push(
      or(ilike(jobs.licensePlate, q), ilike(jobs.customerName, q))!
    );
  }
  if (filters.status) conditions.push(eq(jobs.status, filters.status));
  if (filters.mechanicId === "unassigned") {
    conditions.push(sql`${jobs.mechanicId} is null`);
  } else if (filters.mechanicId) {
    conditions.push(eq(jobs.mechanicId, filters.mechanicId));
  }

  const rows = await db
    .select()
    .from(jobs)
    .where(and(...conditions))
    .orderBy(asc(jobs.startsAt));

  let result = await attachParts(rows.map(toJob));

  if (filters.partsMissing) {
    result = result.filter((j) =>
      j.parts.some((p) => p.status !== "geliefert")
    );
  }

  return result;
}

export async function getJob(id: string): Promise<JobWithParts | null> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, id), eq(jobs.workshopId, workshopId)));
  if (!row) return null;
  const [withParts] = await attachParts([toJob(row)]);
  return withParts;
}

export async function createJob(input: NewJobInput): Promise<Job> {
  const { db, workshopId } = await getStaffScope();
  const workshop = await getCurrentWorkshop();
  const [row] = await db
    .insert(jobs)
    .values({
      workshopId,
      customerId: input.customerId ?? null,
      vehicleId: input.vehicleId ?? null,
      bayId: input.bayId ?? null,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      vehicleMake: input.vehicleMake,
      vehicleModel: input.vehicleModel,
      licensePlate: input.licensePlate,
      vehicleHsn: input.vehicleHsn ?? null,
      vehicleTsn: input.vehicleTsn ?? null,
      mileageKm: input.mileageKm ?? null,
      serviceType: input.serviceType,
      serviceLabel: input.serviceLabel,
      date: input.date,
      slot: input.slot,
      startsAt: zonedToUtc(input.date, input.slot, workshop.timezone),
      durationMinutes: input.durationMinutes,
      bufferMinutes: input.bufferMinutes ?? 0,
      mechanicId: input.mechanicId ?? null,
      source: input.source ?? "manual",
      createdByAi: input.createdByAi ?? false,
      notes: input.notes ?? null,
    })
    .returning();
  return toJob(row);
}

async function updateJob(
  id: string,
  values: Partial<typeof jobs.$inferInsert>
): Promise<Job> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .update(jobs)
    .set(values)
    .where(and(eq(jobs.id, id), eq(jobs.workshopId, workshopId)))
    .returning();
  if (!row) throw new Error("Auftrag nicht gefunden.");
  return toJob(row);
}

export async function updateJobStatus(
  id: string,
  status: JobStatus
): Promise<Job> {
  return updateJob(id, { status });
}

/** Moving date/slot without touching starts_at lets the DB trigger recompute it in workshop time. */
export async function checkInJob(id: string): Promise<Job> {
  const { db, workshopId } = await getStaffScope();
  // Only the first check-in counts (and notifies the customer).
  await db
    .update(jobs)
    .set({ checkedInAt: new Date() })
    .where(and(eq(jobs.id, id), eq(jobs.workshopId, workshopId), sql`${jobs.checkedInAt} is null`));
  const job = await getJob(id);
  if (!job) throw new Error("Auftrag nicht gefunden.");
  return job;
}

export async function rescheduleJob(
  id: string,
  date: string,
  slot: string
): Promise<Job> {
  return updateJob(id, { date, slot });
}

export async function assignMechanic(
  id: string,
  mechanicId: string | null
): Promise<Job> {
  return updateJob(id, { mechanicId });
}

export async function updateJobNotes(
  id: string,
  notes: string | null
): Promise<Job> {
  return updateJob(id, { notes });
}

export async function getTodayKpis(today: string): Promise<{
  jobsToday: number;
  missingParts: number;
  freeCapacityHours: number;
}> {
  const todaysJobs = await listJobsInRange(today, addDaysISO(today, 1));
  const jobsToday = todaysJobs.length;
  const missingParts = todaysJobs.filter((j) =>
    j.parts.some((p) => p.status !== "geliefert")
  ).length;

  const { getBookedHoursByMechanicForDate } = await import("./mechanics");
  const { listMechanics } = await import("./mechanics");
  const [booked, mechanics] = await Promise.all([
    getBookedHoursByMechanicForDate(today),
    listMechanics(),
  ]);
  const totalCapacity = mechanics.reduce(
    (sum, m) => sum + m.dailyCapacityHours,
    0
  );
  const totalBooked = mechanics.reduce(
    (sum, m) => sum + (booked.get(m.id) ?? 0),
    0
  );
  const freeCapacityHours = Math.max(0, totalCapacity - totalBooked);

  return { jobsToday, missingParts, freeCapacityHours };
}

/** Restricts a job_parts write to parts whose job belongs to the caller's workshop. */
async function partScope(partId: string) {
  const { db, workshopId } = await getStaffScope();
  const ownJobs = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(eq(jobs.workshopId, workshopId));
  return { db, where: and(eq(jobParts.id, partId), inArray(jobParts.jobId, ownJobs)) };
}

export async function updatePartStatus(
  partId: string,
  status: PartStatus,
  etaDate?: string | null
): Promise<JobPart> {
  const { db, where } = await partScope(partId);
  const [row] = await db
    .update(jobParts)
    .set({ status, ...(etaDate !== undefined ? { etaDate } : {}) })
    .where(where)
    .returning();
  if (!row) throw new Error("Ersatzteil nicht gefunden.");
  return toPart(row);
}

export async function addJobPart(
  jobId: string,
  name: string,
  etaDate?: string | null
): Promise<JobPart> {
  const job = await getJob(jobId);
  if (!job) throw new Error("Auftrag nicht gefunden.");
  const { db } = await getStaffScope();
  const [row] = await db
    .insert(jobParts)
    .values({ jobId, name, etaDate: etaDate ?? null })
    .returning();
  return toPart(row);
}

export async function removeJobPart(partId: string): Promise<void> {
  const { db, where } = await partScope(partId);
  await db.delete(jobParts).where(where);
}
