import "server-only";
import { and, asc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { getStaffDb } from "@/lib/db/staff-client";
import { jobParts, jobs } from "@/lib/db/schema";
import { addDaysISO } from "@/lib/domain/calendar";
import type {
  Job,
  JobPart,
  JobStatus,
  JobWithParts,
  NewJobInput,
  PartStatus,
} from "./types";

function toJob(row: typeof jobs.$inferSelect): Job {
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
    status: row.status,
    mechanicId: row.mechanicId,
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
  const ids = jobRows.map((j) => j.id);
  const parts = await (await getStaffDb())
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

export async function listJobsInRange(
  startDate: string,
  endDateExclusive: string
): Promise<JobWithParts[]> {
  const rows = await (await getStaffDb())
    .select()
    .from(jobs)
    .where(and(gte(jobs.date, startDate), lt(jobs.date, endDateExclusive)))
    .orderBy(asc(jobs.date), asc(jobs.slot));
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
  const conditions = [];
  if (filters.search) {
    const q = `%${filters.search}%`;
    conditions.push(
      or(ilike(jobs.licensePlate, q), ilike(jobs.customerName, q))
    );
  }
  if (filters.status) conditions.push(eq(jobs.status, filters.status));
  if (filters.mechanicId === "unassigned") {
    conditions.push(sql`${jobs.mechanicId} is null`);
  } else if (filters.mechanicId) {
    conditions.push(eq(jobs.mechanicId, filters.mechanicId));
  }

  const rows = await (await getStaffDb())
    .select()
    .from(jobs)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(jobs.date), asc(jobs.slot));

  let result = await attachParts(rows.map(toJob));

  if (filters.partsMissing) {
    result = result.filter((j) =>
      j.parts.some((p) => p.status !== "geliefert")
    );
  }

  return result;
}

export async function getJob(id: string): Promise<JobWithParts | null> {
  const [row] = await (await getStaffDb()).select().from(jobs).where(eq(jobs.id, id));
  if (!row) return null;
  const [withParts] = await attachParts([toJob(row)]);
  return withParts;
}

export async function createJob(input: NewJobInput): Promise<Job> {
  const [row] = await (await getStaffDb())
    .insert(jobs)
    .values({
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
      durationMinutes: input.durationMinutes,
      mechanicId: input.mechanicId ?? null,
      notes: input.notes ?? null,
    })
    .returning();
  return toJob(row);
}

export async function updateJobStatus(
  id: string,
  status: JobStatus
): Promise<Job> {
  const [row] = await (await getStaffDb())
    .update(jobs)
    .set({ status, updatedAt: new Date() })
    .where(eq(jobs.id, id))
    .returning();
  return toJob(row);
}

export async function rescheduleJob(
  id: string,
  date: string,
  slot: string
): Promise<Job> {
  const [row] = await (await getStaffDb())
    .update(jobs)
    .set({ date, slot, updatedAt: new Date() })
    .where(eq(jobs.id, id))
    .returning();
  return toJob(row);
}

export async function assignMechanic(
  id: string,
  mechanicId: string | null
): Promise<Job> {
  const [row] = await (await getStaffDb())
    .update(jobs)
    .set({ mechanicId, updatedAt: new Date() })
    .where(eq(jobs.id, id))
    .returning();
  return toJob(row);
}

export async function updateJobNotes(
  id: string,
  notes: string | null
): Promise<Job> {
  const [row] = await (await getStaffDb())
    .update(jobs)
    .set({ notes, updatedAt: new Date() })
    .where(eq(jobs.id, id))
    .returning();
  return toJob(row);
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

export async function updatePartStatus(
  partId: string,
  status: PartStatus,
  etaDate?: string | null
): Promise<JobPart> {
  const [row] = await (await getStaffDb())
    .update(jobParts)
    .set({ status, ...(etaDate !== undefined ? { etaDate } : {}) })
    .where(eq(jobParts.id, partId))
    .returning();
  return toPart(row);
}

export async function addJobPart(
  jobId: string,
  name: string,
  etaDate?: string | null
): Promise<JobPart> {
  const [row] = await (await getStaffDb())
    .insert(jobParts)
    .values({ jobId, name, etaDate: etaDate ?? null })
    .returning();
  return toPart(row);
}

export async function removeJobPart(partId: string): Promise<void> {
  await (await getStaffDb()).delete(jobParts).where(eq(jobParts.id, partId));
}
