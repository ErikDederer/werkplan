import type { JobWithParts, Mechanic } from "@/lib/repositories/types";
import { SERVICE_REQUIRED_SKILL, type ServiceId } from "@/lib/domain/services";

/** Booked hours per mechanic on one date, computed from an already-loaded
 * job list (avoids a round-trip when the caller already has the jobs). */
export function mechanicLoadsForDate(
  jobs: JobWithParts[],
  mechanics: Mechanic[],
  date: string
): { mechanic: Mechanic; bookedHours: number }[] {
  return mechanics.map((mechanic) => {
    const bookedMinutes = jobs
      .filter(
        (j) =>
          j.date === date &&
          j.mechanicId === mechanic.id &&
          j.status !== "abgeholt"
      )
      .reduce((sum, j) => sum + j.durationMinutes, 0);
    return { mechanic, bookedHours: bookedMinutes / 60 };
  });
}

/** The least-loaded mechanic (by booked/capacity ratio) qualified for a
 * job's service, on the job's date — used by the one-click assign action
 * in the workload view's unassigned pool. */
export function pickLeastLoadedMechanic(
  job: Pick<JobWithParts, "serviceType" | "date">,
  mechanics: Mechanic[],
  weekJobs: JobWithParts[]
): Mechanic | null {
  const requiredSkill = SERVICE_REQUIRED_SKILL[job.serviceType as ServiceId];
  const qualified = requiredSkill
    ? mechanics.filter((m) => m.skills.includes(requiredSkill))
    : mechanics;
  if (qualified.length === 0) return null;

  const loads = mechanicLoadsForDate(weekJobs, qualified, job.date);
  loads.sort(
    (a, b) =>
      a.bookedHours / a.mechanic.dailyCapacityHours -
      b.bookedHours / b.mechanic.dailyCapacityHours
  );
  return loads[0]?.mechanic ?? null;
}
