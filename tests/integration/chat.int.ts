// End-to-end chat turn against the demo database with a scripted model:
// search → slots → booking, then checks the links WerkPlan relies on.
// Opt-in (writes and cleans up): `npm run test:int`.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from 'dotenv';
import { eq, inArray } from 'drizzle-orm';
import type Anthropic from '@anthropic-ai/sdk';
import { getDb } from '../../lib/db/client';
import { aiAuditLog, aiConversations, aiMessages, bookingRequests, customers, jobs, notifications, vehicles, workshops } from '../../lib/db/schema';
import { handleChatMessage } from '../../lib/ai/chat-service';
import type { ChatModel, ModelRequest, ModelResponse } from '../../lib/ai/model';

// getDb() reads SUPABASE_DB_URL lazily, on first query.
config({ path: '.env.local' });

const WORKSHOP = '11111111-1111-4111-8111-111111111111';
const PHONE = '+49 170 9988776';
const db = getDb();
let conversationId: string | undefined;

after(async () => {
  if (conversationId) {
    const [c] = await db.select().from(aiConversations).where(eq(aiConversations.id, conversationId));
    if (c?.bookingRequestId) await db.delete(bookingRequests).where(eq(bookingRequests.id, c.bookingRequestId));
    if (c?.jobId) await db.delete(jobs).where(eq(jobs.id, c.jobId));
    await db.delete(aiAuditLog).where(eq(aiAuditLog.conversationId, conversationId));
    await db.delete(aiConversations).where(eq(aiConversations.id, conversationId));
    if (c?.customerId) {
      await db.delete(notifications).where(eq(notifications.customerId, c.customerId));
      await db.delete(vehicles).where(eq(vehicles.customerId, c.customerId));
      await db.delete(customers).where(eq(customers.id, c.customerId));
    }
  }
  await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end();
});

type Step = (req: ModelRequest) => Anthropic.Beta.BetaContentBlock[];
const lastToolResult = (req: ModelRequest) => {
  const last = req.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[];
  return JSON.parse(last[0].content as string);
};
const call = (name: string, input: unknown) => [{ type: 'tool_use', id: `tu_${name}`, name, input } as Anthropic.Beta.BetaContentBlock];

class Script implements ChatModel {
  readonly name = 'scripted';
  constructor(private steps: Step[]) {}
  async respond(req: ModelRequest): Promise<ModelResponse> {
    const content = this.steps.shift()!(req);
    return { content, stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', model: this.name };
  }
}

test('a Turkish chat books an A/C service and links everything for the workshop', async () => {
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, WORKSHOP));
  let serviceId = '';
  let startsAt = '';
  const model = new Script([
    () => call('search_services', { query: 'Klimaanlage kühlt nicht', category: null }),
    (req) => {
      serviceId = lastToolResult(req).services[0].id;
      return call('get_free_slots', { service_ids: [serviceId], date_from: null, date_to: null, time_of_day: 'any' });
    },
    (req) => {
      startsAt = lastToolResult(req).slots.at(-1).starts_at;
      return call('create_booking', {
        service_ids: [serviceId], starts_at: startsAt,
        customer: { name: 'KI Testkunde', phone: PHONE, email: null },
        vehicle: { make: 'Opel', model: 'Astra', year: 2019, license_plate: 'BS-KI 42', mileage_km: null },
        notes_de: 'Klimaanlage kühlt seit zwei Wochen kaum noch.',
        summary_de: 'Kunde (Türkisch) bucht Klimaservice für Opel Astra.',
        customer_language: 'tr', reminder_opt_in: true, customer_confirmed: true,
      });
    },
    () => [{ type: 'text', text: 'Randevunuz alındı.', citations: null } as Anthropic.Beta.BetaContentBlock],
  ]);

  const reply = await handleChatMessage({
    db, workshop, ip: '198.51.100.77', privacyAccepted: true, model,
    message: 'Merhaba, klimam soğutmuyor. Evet, randevuyu onaylıyorum.',
  });
  conversationId = reply.conversationId;

  assert.equal(reply.reply, 'Randevunuz alındı.');
  assert.equal(reply.status, 'booked');
  assert.equal(reply.language, 'tr');
  assert.equal(reply.dir, 'ltr');
  assert.ok(reply.token && reply.token.length > 30);
  assert.equal(reply.ui.booking?.status, 'booked');

  const [conv] = await db.select().from(aiConversations).where(eq(aiConversations.id, conversationId));
  assert.ok(conv.jobId && conv.customerId && conv.bookingRequestId);
  assert.equal(conv.summaryDe, 'Kunde (Türkisch) bucht Klimaservice für Opel Astra.');

  const [job] = await db.select().from(jobs).where(eq(jobs.id, conv.jobId!));
  assert.equal(job.source, 'ai_chat');
  assert.equal(job.createdByAi, true);
  assert.match(job.notes ?? '', /^\[KI-Chat\] Klimaanlage/);
  assert.equal(job.startsAt.toISOString(), new Date(startsAt).toISOString());

  const [customer] = await db.select().from(customers).where(eq(customers.id, conv.customerId!));
  assert.equal(customer.preferredLanguage, 'tr');

  const msgs = await db.select().from(aiMessages).where(eq(aiMessages.conversationId, conversationId));
  assert.equal(msgs.filter((m) => m.displayText).length, 2, 'customer message + final reply are visible');

  const audit = await db.select().from(aiAuditLog).where(inArray(aiAuditLog.conversationId, [conversationId]));
  const booking = audit.find((a) => a.action === 'create_booking');
  assert.equal(booking?.status, 'executed');
  assert.ok(!JSON.stringify(booking?.input).includes('9988776'), 'phone is masked in the audit log');

  // Continuing requires the token.
  await assert.rejects(
    handleChatMessage({ db, workshop, ip: '198.51.100.77', conversationId, token: 'x'.repeat(43), message: 'Hallo', model }),
    /nicht gefunden/
  );
});
