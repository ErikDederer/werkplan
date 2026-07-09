// Local-calendar-day serialization. `d.toISOString()` converts to UTC first,
// which silently shifts the date by a day in any UTC+ timezone (all of
// Europe included) for a Date built from local-time components — exactly
// what every caller in this file does. Use local getters instead.
function toISODate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Parses a "YYYY-MM-DD" string as a local-timezone Date at midnight. */
export function parseDateISO(dateISO: string): Date {
  const [year, month, day] = dateISO.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function addDaysISO(dateISO: string, days: number): string {
  const d = parseDateISO(dateISO);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function mondayOf(dateISO: string): string {
  const d = parseDateISO(dateISO);
  const weekday = d.getDay(); // 0 = Sunday
  const diff = weekday === 0 ? -6 : 1 - weekday;
  d.setDate(d.getDate() + diff);
  return toISODate(d);
}

export function todayISO(): string {
  return toISODate(new Date());
}

/** Mon–Fri dates starting at `mondayISO`. */
export function weekdayDates(mondayISO: string): string[] {
  return [0, 1, 2, 3, 4].map((i) => addDaysISO(mondayISO, i));
}

export function formatDayLabel(dateISO: string): string {
  return parseDateISO(dateISO).toLocaleDateString("de-DE", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
}

export function formatFullDayLabel(dateISO: string): string {
  return parseDateISO(dateISO).toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function formatWeekRangeLabel(mondayISO: string): string {
  const friday = addDaysISO(mondayISO, 4);
  const monthFmt: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  const start = parseDateISO(mondayISO).toLocaleDateString("de-DE", monthFmt);
  const end = parseDateISO(friday).toLocaleDateString("de-DE", {
    ...monthFmt,
    year: "numeric",
  });
  return `${start} – ${end}`;
}
