// Integration test against a real database (the demo project): concurrent
// bookings for the same slot must never double-book. Opt-in, because it
// writes (and cleans up) rows: `npm run test:int`.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { and, eq, inArray } from 'drizzle-orm';

import { getDb } from '../../lib/db/client';
import { customers, jobs, notifications, services, vehicles } from '../../lib/db/schema';
import { bookAppointment, SlotUnavailableError } from '../../lib/scheduling/booking';
import { loadSchedulingContext, loadServices } from '../../lib/scheduling/context';
import { findFreeSlots } from '../../lib/scheduling/engine';
import { computeRequirements } from '../../lib/scheduling/requirements';
import { addDays, utcToZoned } from '../../lib/scheduling/time';

// getDb() reads SUPABASE_DB_URL lazily, on first query.
config({ path: '.env.local' });

const WORKSHOP = '11111111-1111-4111-8111-111111111111';
const MARKER = 'Integrationstest';
const db = getDb();
const createdJobs: string[] = [];

after(async () => {
  if (createdJobs.length) await db.delete(jobs).where(inArray(jobs.id, createdJobs));
  const testCustomers = await db.select({ id: customers.id }).from(customers)
    .where(and(eq(customers.workshopId, WORKSHOP), eq(customers.name, MARKER)));
  const ids = testCustomers.map((c) => c.id);
  if (ids.length) {
    await db.delete(notifications).where(inArray(notifications.customerId, ids));
    await db.delete(vehicles).where(inArray(vehicles.customerId, ids));
    await db.delete(customers).where(inArray(customers.id, ids));
  }
  await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end();
});

function input(serviceId: string, startsAt: Date, n: number) {
  return {
    workshopId: WORKSHOP,
    serviceIds: [serviceId],
    startsAt,
    customer: { name: MARKER, phone: `+49 170 000000${n}` },
    vehicle: { licensePlate: `IT-ST ${100 + n}`, make: 'Volkswagen', model: 'Golf' },
    source: 'website' as const,
    actor: 'public' as const,
  };
}

test('parallel bookings for a single-bay service: exactly one wins', async () => {
  const [service] = await db.select().from(services)
    .where(and(eq(services.workshopId, WORKSHOP), eq(services.slug, 'reifenwechsel')));
  assert.ok(service, 'demo catalog seeded');

  const now = new Date();
  const today = utcToZoned(now, 'Europe/Berlin').date;
  const ctx = await loadSchedulingContext(db, WORKSHOP, today, addDays(today, 14));
  const req = computeRequirements(await loadServices(db, WORKSHOP, { ids: [service.id] }));
  const [slot] = findFreeSlots(ctx, req, { from: addDays(today, 7), to: addDays(today, 14), now, limit: 1 });
  assert.ok(slot, 'a free slot exists next week');

  const results = await Promise.allSettled(
    [1, 2, 3, 4].map((n) => bookAppointment(db, input(service.id, slot.startsAt, n), now)));

  const won = results.filter((r) => r.status === 'fulfilled');
  const lost = results.filter((r) => r.status === 'rejected');
  for (const r of won) createdJobs.push((r as PromiseFulfilledResult<{ jobId: string }>).value.jobId);

  // Only one Reifenmontageplatz exists, so only one booking can hold it.
  assert.equal(won.length, 1, `exactly one booking succeeds, got ${won.length}`);
  for (const r of lost) {
    assert.ok((r as PromiseRejectedResult).reason instanceof SlotUnavailableError,
      `losers get SlotUnavailableError, got ${(r as PromiseRejectedResult).reason} cause=${JSON.stringify({ code: ((r as PromiseRejectedResult).reason as { cause?: { code?: string; message?: string } }).cause?.code, msg: ((r as PromiseRejectedResult).reason as { cause?: { message?: string } }).cause?.message })}`);
  }
});

test('a booked slot is no longer offered', async () => {
  const [service] = await db.select().from(services)
    .where(and(eq(services.workshopId, WORKSHOP), eq(services.slug, 'reifenwechsel')));
  const [job] = await db.select().from(jobs).where(inArray(jobs.id, createdJobs));
  const now = new Date();
  const ctx = await loadSchedulingContext(db, WORKSHOP, job.date, job.date);
  const req = computeRequirements(await loadServices(db, WORKSHOP, { ids: [service.id] }));
  const slots = findFreeSlots(ctx, req, { from: job.date, to: job.date, now });
  assert.ok(!slots.some((s) => s.startsAt.getTime() === job.startsAt.getTime()));
});
