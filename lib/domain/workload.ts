import type { JobWithParts, Mechanic } from "@/lib/repositories/types";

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
