import "server-only";
import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { getStaffDb } from "@/lib/db/staff-client";
import { jobs, mechanics } from "@/lib/db/schema";
import type { Mechanic } from "./types";

function toMechanic(row: typeof mechanics.$inferSelect): Mechanic {
  return {
    id: row.id,
    name: row.name,
    initials: row.initials,
    colorHex: row.colorHex,
    skills: row.skills,
    dailyCapacityHours: row.dailyCapacityHours,
  };
}

export async function listMechanics(): Promise<Mechanic[]> {
  const rows = await (await getStaffDb()).select().from(mechanics).orderBy(mechanics.name);
  return rows.map(toMechanic);
}

/** Booked hours per mechanic for a single date, excluding cancelled/void statuses (none exist yet, all statuses count). */
export async function getBookedHoursByMechanicForDate(
  date: string
): Promise<Map<string, number>> {
  const rows = await (await getStaffDb())
    .select({
      mechanicId: jobs.mechanicId,
      durationMinutes: jobs.durationMinutes,
    })
    .from(jobs)
    .where(and(eq(jobs.date, date), ne(jobs.status, "abgeholt")));

  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.mechanicId) continue;
    map.set(
      row.mechanicId,
      (map.get(row.mechanicId) ?? 0) + row.durationMinutes / 60
    );
  }
  return map;
}

/** Booked hours per mechanic across a date range (inclusive), keyed by "mechanicId|date". */
export async function getBookedHoursByMechanicForRange(
  startDate: string,
  endDateExclusive: string
): Promise<Map<string, number>> {
  const rows = await (await getStaffDb())
    .select({
      mechanicId: jobs.mechanicId,
      date: jobs.date,
      durationMinutes: jobs.durationMinutes,
    })
    .from(jobs)
    .where(
      and(
        gte(jobs.date, startDate),
        lt(jobs.date, endDateExclusive),
        ne(jobs.status, "abgeholt")
      )
    );

  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.mechanicId) continue;
    const key = `${row.mechanicId}|${row.date}`;
    map.set(key, (map.get(key) ?? 0) + row.durationMinutes / 60);
  }
  return map;
}

export async function getMechanicsByIds(ids: string[]): Promise<Mechanic[]> {
  if (ids.length === 0) return [];
  const rows = await (await getStaffDb())
    .select()
    .from(mechanics)
    .where(inArray(mechanics.id, ids));
  return rows.map(toMechanic);
}
