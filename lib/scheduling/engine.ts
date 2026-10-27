import type { BookingRequirements } from "./requirements";
import type { Assignment, FreeSlot, SchedulingContext } from "./types";
import {
  addDays,
  isoWeekday,
  minutesToTime,
  timeToMinutes,
  utcToZoned,
  zonedToUtc,
} from "./time";

export type SlotQuery = {
  /** First and last workshop-local date to search, inclusive. */
  from: string;
  to: string;
  now: Date;
  /** Stop after this many slots (e.g. "next 5 free slots" for the assistant). */
  limit?: number;
  /** Only consider this mechanic (staff picked one explicitly). */
  mechanicId?: string | null;
};

type Interval = { start: number; end: number };

function overlaps(list: Interval[] | undefined, start: number, end: number) {
  return !!list?.some((b) => b.start < end && start < b.end);
}

function inRange(date: string, r: { startsOn: string; endsOn: string }) {
  return r.startsOn <= date && date <= r.endsOn;
}

/**
 * Free start times for a job with the given requirements.
 *
 * A start is free when, for the whole duration (+ buffer for the
 * resources):
 * - it lies inside one opening-hours window (jobs don't span the lunch
 *   break) on a day without closure, after the minimum lead time and
 *   within the booking horizon;
 * - at least one mechanic with every required skill has a shift covering
 *   it, isn't absent that day and isn't busy;
 * - if a bay type is required, a bay of that type isn't busy.
 *
 * The database's exclusion constraints remain the final authority — this
 * computes what to offer, booking.ts handles the race when two customers
 * pick the same slot.
 */
export function findFreeSlots(
  ctx: SchedulingContext,
  req: BookingRequirements,
  query: SlotQuery
): FreeSlot[] {
  const today = utcToZoned(query.now, ctx.timezone).date;
  const lastDate = minDate(query.to, addDays(today, ctx.bookingHorizonDays));
  const earliestStart = query.now.getTime() + ctx.minLeadMinutes * 60_000;
  const step = ctx.slotStepMinutes;

  const qualified = ctx.mechanics.filter(
    (m) =>
      req.skills.every((s) => m.skills.includes(s)) &&
      (!query.mechanicId || m.id === query.mechanicId)
  );
  const bays = req.bayType
    ? ctx.bays.filter((b) => b.bayType === req.bayType)
    : [];
  if (qualified.length === 0 || (req.bayType && bays.length === 0)) return [];

  const busyByMechanic = new Map<string, Interval[]>();
  const busyByBay = new Map<string, Interval[]>();
  const bookedMinutes = new Map<string, number>(); // "mechanicId|date"
  for (const b of ctx.busy) {
    const interval = { start: b.start.getTime(), end: b.end.getTime() };
    if (b.mechanicId) {
      push(busyByMechanic, b.mechanicId, interval);
      const key = `${b.mechanicId}|${utcToZoned(b.start, ctx.timezone).date}`;
      bookedMinutes.set(
        key,
        (bookedMinutes.get(key) ?? 0) + (interval.end - interval.start) / 60_000
      );
    }
    if (b.bayId) push(busyByBay, b.bayId, interval);
  }

  const result: FreeSlot[] = [];
  for (
    let date = maxDate(query.from, today);
    date <= lastDate;
    date = addDays(date, 1)
  ) {
    if (ctx.closures.some((c) => inRange(date, c))) continue;
    const weekday = isoWeekday(date);

    // Specialists last: among equally loaded mechanics, keep the ones with
    // rarer extra skills free for jobs only they can do.
    const dayMechanics = qualified
      .filter((m) => !ctx.absences.some((a) => a.mechanicId === m.id && inRange(date, a)))
      .sort(
        (a, b) =>
          (bookedMinutes.get(`${a.id}|${date}`) ?? 0) -
            (bookedMinutes.get(`${b.id}|${date}`) ?? 0) ||
          a.skills.length - b.skills.length
      );
    if (dayMechanics.length === 0) continue;

    const windows = ctx.openingHours
      .filter((w) => w.weekday === weekday)
      .sort((a, b) => a.start.localeCompare(b.start));

    for (const window of windows) {
      const open = timeToMinutes(window.start);
      const close = timeToMinutes(window.end);
      for (let m = open; m + req.durationMinutes <= close; m += step) {
        const time = minutesToTime(m);
        const startsAt = zonedToUtc(date, time, ctx.timezone);
        const start = startsAt.getTime();
        if (start < earliestStart) continue;
        const end = start + req.durationMinutes * 60_000;
        const blockedUntil = end + req.bufferMinutes * 60_000;

        const mechanicsFree = dayMechanics.filter(
          (mech) =>
            ctx.shifts.some(
              (s) =>
                s.mechanicId === mech.id &&
                s.weekday === weekday &&
                timeToMinutes(s.start) <= m &&
                m + req.durationMinutes <= timeToMinutes(s.end)
            ) && !overlaps(busyByMechanic.get(mech.id), start, blockedUntil)
        );
        if (mechanicsFree.length === 0) continue;

        const baysFree = bays.filter(
          (b) => !overlaps(busyByBay.get(b.id), start, blockedUntil)
        );
        if (req.bayType && baysFree.length === 0) continue;

        const options: Assignment[] = [];
        for (const mech of mechanicsFree) {
          if (req.bayType) {
            for (const bay of baysFree) {
              options.push({ mechanicId: mech.id, bayId: bay.id });
            }
          } else {
            options.push({ mechanicId: mech.id, bayId: null });
          }
        }

        result.push({ date, time, startsAt, endsAt: new Date(end), options });
        if (query.limit && result.length >= query.limit) return result;
      }
    }
  }
  return result;
}

/** The free slot starting exactly at `startsAt`, or null if it isn't bookable. */
export function findSlotAt(
  ctx: SchedulingContext,
  req: BookingRequirements,
  startsAt: Date,
  now: Date,
  mechanicId?: string | null
): FreeSlot | null {
  const date = utcToZoned(startsAt, ctx.timezone).date;
  return (
    findFreeSlots(ctx, req, { from: date, to: date, now, mechanicId }).find(
      (s) => s.startsAt.getTime() === startsAt.getTime()
    ) ?? null
  );
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function minDate(a: string, b: string) {
  return a < b ? a : b;
}

function maxDate(a: string, b: string) {
  return a > b ? a : b;
}
