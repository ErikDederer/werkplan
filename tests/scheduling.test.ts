import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeRequirements, type ServiceRequirement } from '../lib/scheduling/requirements';
import { findFreeSlots, findSlotAt } from '../lib/scheduling/engine';
import { addDays, isoWeekday, utcToZoned, zonedToUtc } from '../lib/scheduling/time';
import type { SchedulingContext } from '../lib/scheduling/types';

const TZ = 'Europe/Berlin';
const MONDAY = '2026-11-02';
const FRIDAY = '2026-11-06';

const oil: ServiceRequirement = { id: 'oil', durationMinutes: 60, bufferMinutes: 0, requiredBayType: 'hebebuehne', requiredSkill: 'Motor' };
const wheels: ServiceRequirement = { id: 'wheels', durationMinutes: 30, bufferMinutes: 0, requiredBayType: 'reifenmontage', requiredSkill: 'Reifen' };
const ac: ServiceRequirement = { id: 'ac', durationMinutes: 45, bufferMinutes: 10, requiredBayType: 'arbeitsplatz', requiredSkill: 'Klimaservice' };

const weekdays = [1, 2, 3, 4, 5];
const dayWindows = (weekday: number) => [
  { weekday, start: '08:00', end: '12:00' },
  { weekday, start: '13:00', end: '17:00' },
];

function context(overrides: Partial<SchedulingContext> = {}): SchedulingContext {
  return {
    timezone: TZ,
    slotStepMinutes: 30,
    minLeadMinutes: 0,
    bookingHorizonDays: 28,
    openingHours: weekdays.flatMap(dayWindows),
    closures: [],
    mechanics: [
      { id: 'anna', skills: ['Motor', 'Reifen'] },
      { id: 'ben', skills: ['Reifen'] },
    ],
    shifts: ['anna', 'ben'].flatMap((mechanicId) =>
      weekdays.flatMap((wd) => dayWindows(wd).map((w) => ({ ...w, mechanicId })))),
    absences: [],
    bays: [
      { id: 'lift-1', bayType: 'hebebuehne' },
      { id: 'tyre-1', bayType: 'reifenmontage' },
    ],
    busy: [],
    ...overrides,
  };
}

const at = (date: string, time: string) => zonedToUtc(date, time, TZ);
// Monday 07:00 local, before opening.
const NOW = at(MONDAY, '07:00');

function times(ctx: SchedulingContext, services: ServiceRequirement[], date: string, now = NOW) {
  return findFreeSlots(ctx, computeRequirements(services), { from: date, to: date, now }).map((s) => s.time);
}

describe('computeRequirements', () => {
  test('sums durations, takes the longest buffer and unions skills', () => {
    const req = computeRequirements([oil, wheels, ac]);
    assert.equal(req.durationMinutes, 135);
    assert.equal(req.bufferMinutes, 10);
    assert.deepEqual(req.skills.sort(), ['Klimaservice', 'Motor', 'Reifen']);
    assert.deepEqual(req.serviceIds, ['oil', 'wheels', 'ac']);
  });
  test('escalates to the most capable bay type', () => {
    assert.equal(computeRequirements([wheels, oil]).bayType, 'hebebuehne');
    assert.equal(computeRequirements([wheels, ac]).bayType, 'reifenmontage');
    assert.equal(computeRequirements([{ ...ac, requiredBayType: null }]).bayType, null);
  });
  test('rejects an empty service list', () => {
    assert.throws(() => computeRequirements([]));
  });
});

describe('findFreeSlots', () => {
  test('offers every step inside opening hours and never spans the lunch break', () => {
    assert.deepEqual(times(context(), [oil], MONDAY), [
      '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00',
      '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00',
    ]);
  });

  test('respects the minimum lead time', () => {
    const ctx = context({ minLeadMinutes: 120 });
    const slots = times(ctx, [wheels], MONDAY, at(MONDAY, '09:10'));
    assert.equal(slots[0], '11:30');
  });

  test('a busy mechanic blocks overlapping starts including the buffer', () => {
    const ctx = context({
      busy: [{ mechanicId: 'anna', bayId: null, start: at(MONDAY, '08:00'), end: at(MONDAY, '09:15') }],
    });
    const slots = times(ctx, [oil], MONDAY);
    assert.ok(!slots.includes('08:00'));
    assert.ok(!slots.includes('09:00'), '09:00 collides with the buffer until 09:15');
    assert.equal(slots[0], '09:30');
  });

  test("the new job's own buffer must fit before the next booking", () => {
    const ctx = context({
      busy: [{ mechanicId: 'anna', bayId: null, start: at(MONDAY, '10:00'), end: at(MONDAY, '11:00') }],
    });
    const withBuffer = { ...oil, bufferMinutes: 15 };
    const slots = times(ctx, [withBuffer], MONDAY);
    assert.ok(slots.includes('08:30'), '08:30–09:30 + 15 min ends before 10:00');
    assert.ok(!slots.includes('09:00'), '09:00–10:00 + 15 min overlaps the 10:00 job');
  });

  test('an occupied bay blocks the slot even with free mechanics', () => {
    const ctx = context({
      busy: [{ mechanicId: 'ben', bayId: 'lift-1', start: at(MONDAY, '10:00'), end: at(MONDAY, '11:00') }],
    });
    const slots = times(ctx, [oil], MONDAY);
    assert.ok(!slots.includes('09:30'));
    assert.ok(!slots.includes('10:00'));
    assert.ok(!slots.includes('10:30'));
    assert.ok(slots.includes('11:00'));
  });

  test('an absent mechanic is skipped; nobody else qualified means no slots', () => {
    const ctx = context({ absences: [{ mechanicId: 'anna', startsOn: MONDAY, endsOn: MONDAY }] });
    assert.deepEqual(times(ctx, [oil], MONDAY), []);
    assert.ok(times(ctx, [wheels], MONDAY).length > 0, 'Ben still changes wheels');
    assert.ok(times(ctx, [oil], addDays(MONDAY, 1)).length > 0, 'absence is one day only');
  });

  test('closures and weekends have no slots', () => {
    const ctx = context({ closures: [{ startsOn: MONDAY, endsOn: MONDAY }] });
    assert.deepEqual(times(ctx, [wheels], MONDAY), []);
    assert.deepEqual(times(context(), [wheels], addDays(FRIDAY, 1)), []);
  });

  test('shifts limit when a mechanic can take a job', () => {
    const ctx = context({
      shifts: [
        ...weekdays.flatMap((wd) => dayWindows(wd).map((w) => ({ ...w, mechanicId: 'anna' }))),
        { weekday: 5, start: '08:00', end: '12:00', mechanicId: 'ben' },
      ],
      absences: [{ mechanicId: 'anna', startsOn: FRIDAY, endsOn: FRIDAY }],
    });
    const slots = times(ctx, [wheels], FRIDAY);
    assert.ok(slots.includes('11:30'));
    assert.ok(!slots.some((t) => t >= '13:00'), 'Ben leaves at noon on Fridays');
  });

  test('missing skill or bay type yields nothing', () => {
    assert.deepEqual(times(context(), [ac], MONDAY), []);
    const noTyreBay = context({ bays: [{ id: 'lift-1', bayType: 'hebebuehne' }] });
    assert.deepEqual(times(noTyreBay, [wheels], MONDAY), []);
  });

  test('ranks the less loaded mechanic first, then the less specialised one', () => {
    const req = computeRequirements([wheels]);
    const equal = findFreeSlots(context(), req, { from: MONDAY, to: MONDAY, now: NOW, limit: 1 });
    assert.equal(equal[0].options[0].mechanicId, 'ben', 'equal load: keep Anna (Motor) free');

    const benBusy = context({
      busy: [{ mechanicId: 'ben', bayId: null, start: at(MONDAY, '13:00'), end: at(MONDAY, '16:00') }],
    });
    const loaded = findFreeSlots(benBusy, req, { from: MONDAY, to: MONDAY, now: NOW, limit: 1 });
    assert.equal(loaded[0].options[0].mechanicId, 'anna');
    assert.deepEqual(loaded[0].options.map((o) => o.bayId), ['tyre-1', 'tyre-1']);
  });

  test('limit, horizon and an explicit mechanic restrict the result', () => {
    const req = computeRequirements([wheels]);
    const ctx = context({ bookingHorizonDays: 3 });
    const all = findFreeSlots(ctx, req, { from: MONDAY, to: addDays(MONDAY, 30), now: NOW });
    assert.ok(all.every((s) => s.date <= addDays(MONDAY, 3)));
    assert.equal(findFreeSlots(ctx, req, { from: MONDAY, to: FRIDAY, now: NOW, limit: 5 }).length, 5);
    const onlyAnna = findFreeSlots(ctx, req, { from: MONDAY, to: MONDAY, now: NOW, mechanicId: 'anna' });
    assert.ok(onlyAnna.every((s) => s.options.every((o) => o.mechanicId === 'anna')));
  });

  test('never offers slots in the past', () => {
    const slots = findFreeSlots(context(), computeRequirements([wheels]), { from: '2026-10-01', to: MONDAY, now: NOW });
    assert.ok(slots.every((s) => s.date === MONDAY));
  });

  test('findSlotAt confirms bookable starts and rejects others', () => {
    const req = computeRequirements([oil]);
    assert.ok(findSlotAt(context(), req, at(MONDAY, '09:00'), NOW));
    assert.equal(findSlotAt(context(), req, at(MONDAY, '11:30'), NOW), null, 'would cross lunch');
    assert.equal(findSlotAt(context(), req, at(MONDAY, '09:15'), NOW), null, 'off the 30-minute grid');
  });
});

describe('time helpers', () => {
  test('wall-clock to UTC across the October and March DST switches', () => {
    assert.equal(zonedToUtc('2026-10-23', '08:00', TZ).toISOString(), '2026-10-23T06:00:00.000Z');
    assert.equal(zonedToUtc('2026-10-26', '08:00', TZ).toISOString(), '2026-10-26T07:00:00.000Z');
    assert.equal(zonedToUtc('2027-03-26', '08:00', TZ).toISOString(), '2027-03-26T07:00:00.000Z');
    assert.equal(zonedToUtc('2027-03-29', '08:00', TZ).toISOString(), '2027-03-29T06:00:00.000Z');
  });
  test('UTC back to workshop-local date, time and weekday', () => {
    assert.deepEqual(utcToZoned(new Date('2026-10-26T23:30:00Z'), TZ), {
      date: '2026-10-27', time: '00:30', weekday: 2, minutes: 30,
    });
  });
  test('plain date arithmetic', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(isoWeekday('2026-11-01'), 7);
    assert.equal(isoWeekday(MONDAY), 1);
  });
  test('slots on a DST day map to the right instants', () => {
    // Hypothetical Sunday opening on the October switch day.
    const ctx = context({ openingHours: [{ weekday: 7, start: '08:00', end: '09:00' }],
      shifts: [{ weekday: 7, start: '08:00', end: '09:00', mechanicId: 'ben' }] });
    const slots = findFreeSlots(ctx, computeRequirements([wheels]), {
      from: '2026-10-25', to: '2026-10-25', now: new Date('2026-10-24T12:00:00Z'),
    });
    assert.deepEqual(slots.map((s) => s.startsAt.toISOString()), ['2026-10-25T07:00:00.000Z', '2026-10-25T07:30:00.000Z']);
  });
});

describe('slotGrid', () => {
  test('covers all opening windows and leaves the lunch break out', async () => {
    const { slotGrid } = await import('../lib/scheduling/grid');
    const grid = slotGrid([...dayWindows(1), { weekday: 6, start: '08:00', end: '09:00' }], 30);
    assert.equal(grid[0], '08:00');
    assert.equal(grid.at(-1), '16:30');
    assert.ok(!grid.includes('12:00') && !grid.includes('12:30'));
    assert.equal(grid.length, 16);
  });
});
