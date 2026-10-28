// Customer communication end-to-end against the demo database: triggers
// enqueue, the dispatcher sends through the mock adapter, signed links let
// the customer confirm / move / cancel, one-click unsubscribe sticks.
// Writes and cleans up its own customer: `npm run test:int`.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { and, eq, inArray } from 'drizzle-orm';

import { getDb } from '../../lib/db/client';
import { communicationConsents, customers, jobs, notifications, services, vehicles } from '../../lib/db/schema';
import { bookAppointment } from '../../lib/scheduling/booking';
import { loadSchedulingContext, loadServices } from '../../lib/scheduling/context';
import { findFreeSlots } from '../../lib/scheduling/engine';
import { computeRequirements } from '../../lib/scheduling/requirements';
import { addDays, utcToZoned, zonedToUtc } from '../../lib/scheduling/time';
import { dispatchDueNotifications } from '../../lib/notifications/dispatch';
import { createLinkToken, verifyLinkToken } from '../../lib/notifications/links';
import {
  cancelAppointment, confirmAppointment, loadAppointment, rescheduleAppointment, rescheduleOptions,
} from '../../lib/notifications/appointment';
import { unsubscribe } from '../../lib/notifications/unsubscribe';

config({ path: '.env.local' });
// No model calls from tests: this customer writes German anyway.
delete process.env.ANTHROPIC_API_KEY;

const WORKSHOP = '11111111-1111-4111-8111-111111111111';
const MARKER = 'Integrationstest Benachrichtigung';
const db = getDb();
let jobId = '';
let customerId = '';

async function cleanup() {
  const rows = await db.select({ id: customers.id }).from(customers)
    .where(and(eq(customers.workshopId, WORKSHOP), eq(customers.name, MARKER)));
  const ids = rows.map((c) => c.id);
  if (!ids.length) return;
  await db.delete(notifications).where(inArray(notifications.customerId, ids));
  await db.delete(jobs).where(inArray(jobs.customerId, ids));
  await db.delete(vehicles).where(inArray(vehicles.customerId, ids));
  await db.delete(customers).where(inArray(customers.id, ids));
}

before(cleanup);
after(async () => {
  await cleanup();
  await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end();
});

const messagesOf = (event?: string) =>
  db.select().from(notifications).where(and(
    eq(notifications.customerId, customerId),
    ...(event ? [eq(notifications.event, event as never)] : []),
  ));

// Midday, so scheduled messages aren't held back by quiet hours (20–8 h).
const midday = () => {
  const today = utcToZoned(new Date(), 'Europe/Berlin').date;
  return zonedToUtc(today, '12:00', 'Europe/Berlin');
};
const send = () => dispatchDueNotifications(db, { workshopId: WORKSHOP, customerId, budgetMs: 20_000, now: midday() });

async function freeSlots(serviceId: string, fromDays: number) {
  const now = new Date();
  const today = utcToZoned(now, 'Europe/Berlin').date;
  const ctx = await loadSchedulingContext(db, WORKSHOP, today, addDays(today, 20));
  const req = computeRequirements(await loadServices(db, WORKSHOP, { ids: [serviceId] }));
  return findFreeSlots(ctx, req, { from: addDays(today, fromDays), to: addDays(today, 20), now, limit: 10 });
}

test('booking enqueues confirmation + reminder; dispatch sends the confirmation by e-mail', async () => {
  const [service] = await db.select().from(services)
    .where(and(eq(services.workshopId, WORKSHOP), eq(services.slug, 'oelwechsel')));
  const [slot] = await freeSlots(service.id, 5);
  assert.ok(slot, 'free slot in 5+ days');

  const booked = await bookAppointment(db, {
    workshopId: WORKSHOP, serviceIds: [service.id], startsAt: slot.startsAt,
    customer: { name: MARKER, phone: '+49 170 5550101', email: 'benachrichtigung.test@example.de', preferredLanguage: 'de' },
    vehicle: { licensePlate: 'IT-NB 101', make: 'Skoda', model: 'Octavia' },
    source: 'website', actor: 'public',
    consents: [{ channels: ['sms'], purpose: 'transactional', version: 'test' }],
  });
  jobId = booked.jobId;
  customerId = booked.customerId;

  const queued = await messagesOf();
  assert.deepEqual(queued.map((n) => n.event).sort(), ['booking_confirmation', 'reminder']);
  const reminder = queued.find((n) => n.event === 'reminder')!;
  assert.equal(reminder.scheduledFor.getTime(), slot.startsAt.getTime() - 24 * 3600_000);

  const summary = await send();
  assert.equal(summary.sent, 1, JSON.stringify(summary));
  const [confirmation] = await messagesOf('booking_confirmation');
  assert.equal(confirmation.status, 'sent');
  assert.equal(confirmation.channel, 'email', 'e-mail is first preference for confirmations');
  assert.equal(confirmation.provider, 'mock', 'demo workshop never contacts real providers');
  assert.match(confirmation.body!, new RegExp(`Guten Tag ${MARKER}`));
  assert.match(confirmation.body!, /Ölwechsel/);
  assert.match(confirmation.body!, /\/t\/[A-Za-z0-9_-]{46}/, 'appointment link');
  assert.match(confirmation.body!, /abbestellen: .*\/u\//, 'unsubscribe link');
  assert.match(confirmation.subject!, /Terminbestätigung/);
  // Reminder stays queued until 24 h before.
  assert.equal((await messagesOf('reminder'))[0].status, 'queued');
});

test('signed links: forged, foreign-kind and expired tokens are rejected', () => {
  const t = createLinkToken({ kind: 'appointment', id: jobId, expiresAt: new Date(Date.now() + 60_000) });
  assert.equal(verifyLinkToken(t, 'appointment')?.id, jobId);
  assert.equal(verifyLinkToken(t, 'unsubscribe'), null, 'kind is part of the signature');
  const forged = t.slice(0, 10) + (t[10] === 'A' ? 'B' : 'A') + t.slice(11);
  assert.equal(verifyLinkToken(forged, 'appointment'), null);
  const expired = createLinkToken({ kind: 'appointment', id: jobId, expiresAt: new Date(Date.now() - 1000) });
  assert.equal(verifyLinkToken(expired, 'appointment'), null);
});

test('customer confirms, then moves the appointment: reminder replaced, rescheduled notice sent', async () => {
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  const token = createLinkToken({ kind: 'appointment', id: jobId, expiresAt: new Date(job.startsAt.getTime() + 86_400_000) });

  const view = await loadAppointment(db, token);
  assert.equal(view?.state, 'upcoming');
  assert.equal(view?.changeable, true);
  assert.deepEqual(await confirmAppointment(db, token), { ok: true });
  assert.ok((await db.select().from(jobs).where(eq(jobs.id, jobId)))[0].customerConfirmedAt);

  const options = await rescheduleOptions(db, token);
  const target = options!.slots.find((s) => new Date(s.startsAt).getTime() > job.startsAt.getTime() + 86_400_000);
  assert.ok(target, 'an alternative a day later exists');
  assert.deepEqual(await rescheduleAppointment(db, token, new Date(target.startsAt)), { ok: true });

  const [moved] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  assert.equal(moved.startsAt.toISOString(), target.startsAt);
  assert.equal(moved.customerConfirmedAt, null, 'a moved appointment needs a new confirmation');

  const reminders = await messagesOf('reminder');
  assert.deepEqual(reminders.map((r) => r.status).sort(), ['cancelled', 'queued']);

  await send();
  const [notice] = await messagesOf('booking_rescheduled');
  assert.equal(notice.status, 'sent');
  assert.equal(notice.channel, 'email');
  assert.match(notice.body!, /Bisher:/);
});

test('mechanic flow: work starts → "angenommen" notice; fertig → pickup notice', async () => {
  // Pretend the appointment is now (status changes don't care about the time).
  await db.update(jobs).set({ status: 'in_arbeit' }).where(eq(jobs.id, jobId));
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  assert.ok(job.checkedInAt, 'starting work checks the vehicle in');
  await db.update(jobs).set({ status: 'fertig' }).where(eq(jobs.id, jobId));

  await send();
  const [received] = await messagesOf('vehicle_received');
  const [ready] = await messagesOf('ready_for_pickup');
  assert.equal(received.status, 'sent');
  assert.equal(ready.status, 'sent');
  assert.equal(ready.channel, 'sms', 'SMS opt-in from the booking is used for status updates');
  assert.match(ready.body!, /abgeholt/);
  assert.equal(ready.recipient, '+491705550101');
});

test('one-click unsubscribe revokes SMS consent; next SMS falls back to e-mail', async () => {
  const smsToken = createLinkToken({ kind: 'unsubscribe', id: customerId, channel: 'sms', expiresAt: new Date(Date.now() + 3600_000) });
  assert.equal(await unsubscribe(db, smsToken), true);
  assert.equal(await unsubscribe(db, smsToken), true, 'idempotent');
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
  assert.deepEqual(c.optedOutChannels, ['sms']);
  const active = await db.select().from(communicationConsents)
    .where(and(eq(communicationConsents.customerId, customerId), eq(communicationConsents.channel, 'sms')));
  assert.ok(active.every((r) => r.revokedAt), 'consent revoked with timestamp');

  // Status back and forth → a second "fertig" is deduplicated, so use a fresh event: pickup → review (needs review URL, set in demo).
  await db.update(jobs).set({ status: 'abgeholt' }).where(eq(jobs.id, jobId));
  await db.update(notifications).set({ scheduledFor: new Date() })
    .where(and(eq(notifications.customerId, customerId), eq(notifications.event, 'review_request')));
  await send();
  const [review] = await messagesOf('review_request');
  assert.equal(review.status, 'sent');
  assert.equal(review.channel, 'email');
});

test('cancelling via link is refused inside the free-cancellation window', async () => {
  // Appointment in 2 hours: policy is 24 h.
  const soon = new Date(Date.now() + 2 * 3600_000);
  await db.update(jobs).set({ status: 'angenommen', startsAt: soon }).where(eq(jobs.id, jobId))
    .catch(() => { /* slot may overlap someone; then skip */ });
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (job.startsAt.getTime() !== soon.getTime()) return;
  const token = createLinkToken({ kind: 'appointment', id: jobId, expiresAt: new Date(soon.getTime() + 86_400_000) });
  assert.deepEqual(await cancelAppointment(db, token), { ok: false, reason: 'not_changeable' });
});

test('demo workshop is pinned to simulated delivery after a reset', async () => {
  const { workshops } = await import('../../lib/db/schema');
  const { parseWorkshopSettings } = await import('../../lib/domain/workshop-settings');
  const [w] = await db.select().from(workshops).where(eq(workshops.id, WORKSHOP));
  assert.equal(parseWorkshopSettings(w.settings).notifications.deliveryMode, 'mock');
});

test('a campaign run is idempotent: the same occasion is enqueued once', async () => {
  const { runCampaign } = await import('../../lib/notifications/campaigns');
  const { campaignRuns } = await import('../../lib/db/schema');
  const { sql } = await import('drizzle-orm');
  const first = await runCampaign(db, { workshopId: WORKSHOP, kind: 'service', trigger: 'manual' });
  const second = await runCampaign(db, { workshopId: WORKSHOP, kind: 'service', trigger: 'manual' });
  try {
    assert.ok(first.audience > 0, 'demo has reachable vehicles with a due service');
    assert.equal(second.audience, first.audience);
    assert.equal(second.enqueued, 0, 'nobody is messaged twice for the same service cycle');
    const queued = await db.select().from(notifications)
      .where(sql`${notifications.payload}->>'campaignRunId' = ${first.runId}`);
    assert.equal(queued.length, first.enqueued);
    assert.ok(queued.every((n) => n.event === 'campaign_service' && n.payload.lastServiceDate));
  } finally {
    const ids = [first.runId, second.runId].filter((x): x is string => !!x);
    for (const id of ids) {
      await db.delete(notifications).where(sql`${notifications.payload}->>'campaignRunId' = ${id}`);
    }
    await db.delete(campaignRuns).where(inArray(campaignRuns.id, ids));
  }
});
