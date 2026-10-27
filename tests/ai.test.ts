import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type Anthropic from '@anthropic-ai/sdk';
import { detectLanguage, isRtl } from '../lib/ai/language';
import { redact } from '../lib/ai/redact';
import { filterTimeOfDay, priceRangeText, scoreServices, slotLabelDe } from '../lib/ai/tool-helpers';
import { runTurn, type StoredMessage } from '../lib/ai/runner';
import type { ChatModel, ModelRequest, ModelResponse } from '../lib/ai/model';
import type { ToolExecutor, ToolOutcome } from '../lib/ai/tools';
import { buildSystemPrompt } from '../lib/ai/prompts';

// --- scripted model / executor ------------------------------------------------

type Block = Anthropic.Beta.BetaContentBlock;
const text = (t: string): Block => ({ type: 'text', text: t, citations: null } as Block);
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input } as Block);

class ScriptedModel implements ChatModel {
  readonly name = 'scripted';
  requests: ModelRequest[] = [];
  constructor(private script: { content: Block[]; stop: ModelResponse['stopReason'] }[]) {}
  async respond(request: ModelRequest): Promise<ModelResponse> {
    this.requests.push(structuredClone(request));
    const next = this.script.shift();
    if (!next) throw new Error('script exhausted');
    return { content: next.content, stopReason: next.stop, model: this.name };
  }
}

function executor(outcomes: Record<string, ToolOutcome | ((input: unknown) => ToolOutcome)>) {
  const calls: { name: string; input: unknown }[] = [];
  const exec: ToolExecutor = {
    async execute(name, input) {
      calls.push({ name, input });
      const o = outcomes[name];
      return typeof o === 'function' ? o(input) : o ?? { isError: true, result: { error: 'unknown' } };
    },
  };
  return { exec, calls };
}

/** Loosely typed view of stored blocks for assertions. */
type Loose = Record<string, unknown>;
const blocks = (m: StoredMessage) => m.content as unknown as Loose[];

const SYSTEM = buildSystemPrompt({ workshopName: 'Autowerkstatt Nord', city: 'Braunschweig', today: '2026-10-27', timezone: 'Europe/Berlin' });

// --- language -------------------------------------------------------------------

describe('detectLanguage', () => {
  const cases: [string, string][] = [
    ['de', 'Hallo, meine Bremsen quietschen. Ich hätte gern einen Termin.'],
    ['tr', 'Merhaba, arabamın frenleri ses yapıyor, randevu almak istiyorum lütfen.'],
    ['ru', 'Здравствуйте, у меня скрипят тормоза, можно записаться?'],
    ['uk', 'Добрий день, у мене скриплять гальма, чи можна записатися?'],
    ['pl', 'Dzień dobry, piszczą mi hamulce w samochodzie, czy mogę umówić wizytę?'],
    ['ar', 'مرحبا، الفرامل في سيارتي تصدر صوتا، أريد موعدا من فضلك'],
    ['fa', 'سلام، ترمز ماشین من صدا می‌دهد، می‌خواهم وقت بگیرم'],
    ['en', 'Hi, my brakes are squeaking, can I book an appointment please?'],
  ];
  for (const [lang, sentence] of cases) {
    test(`recognizes ${lang}`, () => assert.equal(detectLanguage(sentence), lang));
  }
  test('returns null when there is nothing to go on', () => {
    assert.equal(detectLanguage('12345 ???'), null);
  });
  test('Arabic and Persian render right-to-left', () => {
    assert.ok(isRtl('ar') && isRtl('fa'));
    assert.ok(!isRtl('de') && !isRtl('tr') && !isRtl(null));
  });
});

// --- data minimization ----------------------------------------------------------

test('audit redaction masks contact data but keeps booking facts', () => {
  const out = redact({
    service_ids: ['a'], starts_at: '2026-11-03T09:00:00Z',
    customer: { name: 'Mehmet Yılmaz', phone: '+49 176 44112233', email: 'm@example.de' },
    vehicle: { license_plate: 'WF-MY 345', make: 'BMW' },
    notes_de: 'Rückruf unter 0176 44112233 oder m.yilmaz@example.de',
  }) as { starts_at: string; vehicle: Loose; customer: Loose };
  assert.equal(out.starts_at, '2026-11-03T09:00:00Z');
  assert.equal(out.vehicle.make, 'BMW');
  assert.notEqual(out.customer.name, 'Mehmet Yılmaz');
  assert.ok(!JSON.stringify(out).includes('44112233'));
  assert.ok(!JSON.stringify(out).includes('example.de'));
  assert.notEqual(out.vehicle.license_plate, 'WF-MY 345');
});

// --- tool helpers ---------------------------------------------------------------

describe('tool helpers', () => {
  const catalog = [
    { id: 'b1', nameDe: 'Bremsbeläge vorne erneuern', nameEn: 'Replace front brake pads', descriptionDe: null, category: 'bremsen' },
    { id: 'b2', nameDe: 'Bremsen-Check', nameEn: 'Brake check', descriptionDe: 'Beläge prüfen', category: 'bremsen' },
    { id: 'k1', nameDe: 'Klimaservice', nameEn: 'A/C service', descriptionDe: 'Kältemittel', category: 'klima' },
    { id: 'h1', nameDe: 'HU/AU mit Prüfingenieur vor Ort', nameEn: 'MOT', descriptionDe: null, category: 'pruefung' },
    { id: 'r1', nameDe: 'Räderwechsel (Sommer/Winter)', nameEn: 'Seasonal wheel change', descriptionDe: null, category: 'reifen' },
  ];
  test('symptoms find the right category even without a name match', () => {
    assert.deepEqual(scoreServices(catalog, 'es quietscht beim Bremsen').map((s) => s.id).sort(), ['b1', 'b2']);
    assert.equal(scoreServices(catalog, 'Klimaanlage kühlt nicht')[0].id, 'k1');
    assert.equal(scoreServices(catalog, 'TÜV fällig')[0].id, 'h1');
    assert.equal(scoreServices(catalog, 'Winterreifen drauf')[0].id, 'r1');
    assert.deepEqual(scoreServices(catalog, ''), []);
  });
  test('time-of-day filter and labels', () => {
    const slots = [{ time: '08:00' }, { time: '11:30' }, { time: '13:00' }];
    assert.deepEqual(filterTimeOfDay(slots, 'morning').map((s) => s.time), ['08:00', '11:30']);
    assert.deepEqual(filterTimeOfDay(slots, 'afternoon').map((s) => s.time), ['13:00']);
    assert.equal(slotLabelDe('2026-11-03', '10:00'), 'Dienstag, 03.11., 10:00 Uhr');
  });
  test('prices read like the catalog', () => {
    assert.equal(priceRangeText(0, 0), 'kostenlos');
    assert.equal(priceRangeText(6900, 12900), '69–129 €');
    assert.equal(priceRangeText(2900, null), 'ab 29 €');
  });
});

// --- runner -------------------------------------------------------------------

describe('runTurn', () => {
  test('tool round-trip: executes, feeds the result back, stores an append-only history', async () => {
    const model = new ScriptedModel([
      { content: [toolUse('t1', 'get_free_slots', { service_ids: ['s'], date_from: null, date_to: null, time_of_day: 'any' })], stop: 'tool_use' },
      { content: [text('Ich habe Dienstag 10:00 oder 13:00 frei.')], stop: 'end_turn' },
    ]);
    const slotsUi = { slots: [{ date: '2026-11-03', time: '10:00', startsAt: '2026-11-03T09:00:00.000Z', label: 'Dienstag, 03.11., 10:00 Uhr' }] };
    const { exec, calls } = executor({ get_free_slots: { result: { slots: [] }, ui: slotsUi } });

    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: 'Wann habt ihr Zeit?' });

    assert.equal(res.reply, 'Ich habe Dienstag 10:00 oder 13:00 frei.');
    assert.deepEqual(res.ui, slotsUi);
    assert.equal(calls.length, 1);
    assert.deepEqual(res.newMessages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
    assert.deepEqual(res.newMessages.map((m) => m.displayText), ['Wann habt ihr Zeit?', null, null, 'Ich habe Dienstag 10:00 oder 13:00 frei.']);
    const toolResult = blocks(res.newMessages[2])[0];
    assert.equal(toolResult.type, 'tool_result');
    assert.equal(toolResult.tool_use_id, 't1');
  });

  test('earlier turns are replayed unchanged (thinking blocks included)', async () => {
    const history: StoredMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'Hallo' }], displayText: 'Hallo' },
      { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, { type: 'text', text: 'Guten Tag!' }], displayText: 'Guten Tag!' },
    ];
    const model = new ScriptedModel([{ content: [text('Gern.')], stop: 'end_turn' }]);
    const { exec } = executor({});
    await runTurn({ model, executor: exec, system: SYSTEM, history, userText: 'Danke' });
    const sent = model.requests[0].messages;
    assert.deepEqual(sent.slice(0, 2), history.map((m) => ({ role: m.role, content: m.content })));
    assert.equal(model.requests[0].tools.length, 5);
  });

  test('booking outcome sets status and the customer language', async () => {
    const model = new ScriptedModel([
      { content: [toolUse('t1', 'create_booking', { customer_confirmed: true })], stop: 'tool_use' },
      { content: [text('Randevunuz alındı: Salı 10:00.')], stop: 'end_turn' },
    ]);
    const { exec } = executor({
      create_booking: { result: { status: 'booked' }, status: 'booked', language: 'tr', ui: { booking: { status: 'booked', date: '2026-11-03', time: '10:00', services: ['Klimaservice'] } } },
    });
    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: 'Evet, onaylıyorum.' });
    assert.equal(res.status, 'booked');
    assert.equal(res.language, 'tr');
    assert.equal(res.ui.booking?.time, '10:00');
  });

  test('tool errors go back to the model flagged as is_error', async () => {
    const model = new ScriptedModel([
      { content: [toolUse('t1', 'handoff_to_human', {})], stop: 'tool_use' },
      { content: [text('Wie lautet Ihre Telefonnummer?')], stop: 'end_turn' },
    ]);
    const { exec } = executor({ handoff_to_human: { isError: true, result: { error: 'Kontakt fehlt' } } });
    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: 'Ich will mit einem Menschen sprechen' });
    assert.equal(blocks(res.newMessages[2])[0].is_error, true);
    assert.equal(res.status, undefined);
  });

  test('a refusal yields a neutral reply and stores nothing from the model', async () => {
    const model = new ScriptedModel([{ content: [], stop: 'refusal' }]);
    const { exec } = executor({});
    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: '...' });
    assert.match(res.reply, /nicht helfen/);
    assert.deepEqual(res.newMessages.map((m) => m.role), ['user']);
  });

  test('a tool_use cut off by max_tokens is not stored', async () => {
    const model = new ScriptedModel([{ content: [text('Einen Moment'), toolUse('t1', 'get_free_slots', {})], stop: 'max_tokens' }]);
    const { exec, calls } = executor({});
    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: 'Termin?' });
    assert.equal(calls.length, 0);
    assert.ok(blocks(res.newMessages[1]).every((b) => b.type !== 'tool_use'));
  });

  test('tool loops are bounded', async () => {
    const loop = Array.from({ length: 10 }, (_, i) => ({ content: [toolUse(`t${i}`, 'search_services', { query: null, category: null })], stop: 'tool_use' as const }));
    const model = new ScriptedModel(loop);
    const { exec, calls } = executor({ search_services: { result: { services: [] } } });
    const res = await runTurn({ model, executor: exec, system: SYSTEM, history: [], userText: 'x' });
    assert.equal(calls.length, 6);
    assert.match(res.reply, /nicht geklappt/);
  });
});

test('system prompt carries the rules that matter', () => {
  assert.match(SYSTEM, /You are an AI, not a person/);
  assert.match(SYSTEM, /Dienstag, 27\.10\.2026/);
  assert.match(SYSTEM, /always write them in German/);
  assert.match(SYSTEM, /Never invent a service, a price/);
  assert.match(SYSTEM, /Arabic/);
});
