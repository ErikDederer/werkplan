import "server-only";
import { and, asc, eq, gte } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import {
  bays,
  mechanicAbsences,
  mechanicShifts,
  mechanics,
  workshopClosures,
  workshopHours,
} from "@/lib/db/schema";
import type { AbsenceReason } from "@/lib/domain/labels";
import { timeToMinutes } from "@/lib/scheduling/time";
import type { WeeklySchedule } from "@/lib/validations/master-data";
import type { BayType } from "./types";

export type TimeWindow = { start: string; end: string };

export type MechanicResource = {
  id: string;
  name: string;
  initials: string;
  colorHex: string;
  skills: string[];
  schedule: { weekday: number; windows: TimeWindow[] }[];
  absences: {
    id: string;
    startsOn: string;
    endsOn: string;
    reason: AbsenceReason;
    note: string | null;
  }[];
};

export type Bay = { id: string; name: string; bayType: BayType; active: boolean };
export type Closure = { id: string; startsOn: string; endsOn: string; reason: string | null };

const hhmm = (t: string) => t.slice(0, 5);

function groupByWeekday<T extends { weekday: number }>(
  rows: T[],
  toWindow: (row: T) => TimeWindow
) {
  return [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    windows: rows
      .filter((r) => r.weekday === weekday)
      .map(toWindow)
      .sort((a, b) => a.start.localeCompare(b.start)),
  }));
}

/** Mechanics with their weekly shifts and current/upcoming absences. */
export async function listMechanicResources(today: string): Promise<MechanicResource[]> {
  const { db, workshopId } = await getStaffScope();
  const [mechanicRows, shiftRows, absenceRows] = await Promise.all([
    db
      .select()
      .from(mechanics)
      .where(and(eq(mechanics.workshopId, workshopId), eq(mechanics.active, true)))
      .orderBy(asc(mechanics.name)),
    db.select().from(mechanicShifts).where(eq(mechanicShifts.workshopId, workshopId)),
    db
      .select()
      .from(mechanicAbsences)
      .where(and(eq(mechanicAbsences.workshopId, workshopId), gte(mechanicAbsences.endsOn, today)))
      .orderBy(asc(mechanicAbsences.startsOn)),
  ]);

  return mechanicRows.map((m) => ({
    id: m.id,
    name: m.name,
    initials: m.initials,
    colorHex: m.colorHex,
    skills: m.skills,
    schedule: groupByWeekday(
      shiftRows.filter((s) => s.mechanicId === m.id),
      (s) => ({ start: hhmm(s.startTime), end: hhmm(s.endTime) })
    ),
    absences: absenceRows
      .filter((a) => a.mechanicId === m.id)
      .map((a) => ({ id: a.id, startsOn: a.startsOn, endsOn: a.endsOn, reason: a.reason, note: a.note })),
  }));
}

async function assertOwnMechanic(mechanicId: string) {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select({ id: mechanics.id })
    .from(mechanics)
    .where(and(eq(mechanics.id, mechanicId), eq(mechanics.workshopId, workshopId)));
  if (!row) throw new Error("Mechaniker nicht gefunden.");
  return { db, workshopId };
}

/** Replaces a mechanic's whole weekly schedule; also keeps daily capacity in sync. */
export async function setMechanicSchedule(mechanicId: string, schedule: WeeklySchedule) {
  const { db, workshopId } = await assertOwnMechanic(mechanicId);
  const rows = schedule.flatMap((d) =>
    d.windows.map((w) => ({
      workshopId,
      mechanicId,
      weekday: d.weekday,
      startTime: w.start,
      endTime: w.end,
    }))
  );
  const minutesByDay = schedule.map((d) =>
    d.windows.reduce((sum, w) => sum + timeToMinutes(w.end) - timeToMinutes(w.start), 0)
  );
  const workingDays = minutesByDay.filter((m) => m > 0);
  const avgHours = workingDays.length
    ? Math.round((workingDays.reduce((a, b) => a + b, 0) / workingDays.length / 60) * 10) / 10
    : 0;

  await db.transaction(async (tx) => {
    await tx.delete(mechanicShifts).where(eq(mechanicShifts.mechanicId, mechanicId));
    if (rows.length) await tx.insert(mechanicShifts).values(rows);
    await tx.update(mechanics).set({ dailyCapacityHours: avgHours }).where(eq(mechanics.id, mechanicId));
  });
}

export async function setMechanicSkills(mechanicId: string, skills: string[]) {
  const { db } = await assertOwnMechanic(mechanicId);
  await db.update(mechanics).set({ skills: [...new Set(skills)] }).where(eq(mechanics.id, mechanicId));
}

export async function addAbsence(input: {
  mechanicId: string;
  startsOn: string;
  endsOn: string;
  reason: AbsenceReason;
  note?: string | null;
}) {
  const { db, workshopId } = await assertOwnMechanic(input.mechanicId);
  await db.insert(mechanicAbsences).values({ ...input, note: input.note || null, workshopId });
}

export async function removeAbsence(id: string) {
  const { db, workshopId } = await getStaffScope();
  await db
    .delete(mechanicAbsences)
    .where(and(eq(mechanicAbsences.id, id), eq(mechanicAbsences.workshopId, workshopId)));
}

export async function listBays(): Promise<Bay[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(bays)
    .where(eq(bays.workshopId, workshopId))
    .orderBy(asc(bays.sortOrder), asc(bays.name));
  return rows.map((b) => ({ id: b.id, name: b.name, bayType: b.bayType, active: b.active }));
}

export async function addBay(input: { name: string; bayType: BayType }) {
  const { db, workshopId } = await getStaffScope();
  await db.insert(bays).values({ ...input, workshopId, sortOrder: 100 });
}

export async function setBayActive(id: string, active: boolean) {
  const { db, workshopId } = await getStaffScope();
  await db.update(bays).set({ active }).where(and(eq(bays.id, id), eq(bays.workshopId, workshopId)));
}

export async function getOpeningHours() {
  const { db, workshopId } = await getStaffScope();
  const rows = await db.select().from(workshopHours).where(eq(workshopHours.workshopId, workshopId));
  return groupByWeekday(rows, (h) => ({ start: hhmm(h.openTime), end: hhmm(h.closeTime) }));
}

export async function setOpeningHours(schedule: WeeklySchedule) {
  const { db, workshopId } = await getStaffScope();
  const rows = schedule.flatMap((d) =>
    d.windows.map((w) => ({ workshopId, weekday: d.weekday, openTime: w.start, closeTime: w.end }))
  );
  await db.transaction(async (tx) => {
    await tx.delete(workshopHours).where(eq(workshopHours.workshopId, workshopId));
    if (rows.length) await tx.insert(workshopHours).values(rows);
  });
}

export async function listClosures(today: string): Promise<Closure[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(workshopClosures)
    .where(and(eq(workshopClosures.workshopId, workshopId), gte(workshopClosures.endsOn, today)))
    .orderBy(asc(workshopClosures.startsOn));
  return rows.map((c) => ({ id: c.id, startsOn: c.startsOn, endsOn: c.endsOn, reason: c.reason }));
}

export async function addClosure(input: { startsOn: string; endsOn: string; reason: string }) {
  const { db, workshopId } = await getStaffScope();
  await db.insert(workshopClosures).values({ ...input, workshopId });
}

export async function removeClosure(id: string) {
  const { db, workshopId } = await getStaffScope();
  await db
    .delete(workshopClosures)
    .where(and(eq(workshopClosures.id, id), eq(workshopClosures.workshopId, workshopId)));
}

