import { minutesToTime, timeToMinutes } from "./time";
import type { WeeklyWindow } from "./types";

/**
 * Row labels for the week calendar: every step that starts inside any
 * opening window of any weekday (lunch breaks stay gaps), ascending.
 */
export function slotGrid(windows: WeeklyWindow[], stepMinutes: number): string[] {
  const starts = new Set<number>();
  for (const w of windows) {
    for (let m = timeToMinutes(w.start); m < timeToMinutes(w.end); m += stepMinutes) {
      starts.add(m);
    }
  }
  return [...starts].sort((a, b) => a - b).map(minutesToTime);
}
