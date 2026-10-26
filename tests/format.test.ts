import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, formatDateDE, formatDuration, formatPriceRange } from '../lib/domain/format';
import { formatLicensePlate, normalizePhone, plateKey } from '../lib/domain/contact';
import { PLAN_FEATURES, resolveFeatures } from '../lib/domain/features';

// Intl inserts a narrow no-break space before "€"; compare on plain spaces.
const plain = (s: string) => s.replace(/ | /g, ' ');

test('catalog price ranges read like a price list', () => {
  assert.equal(formatPriceRange(0, 0), 'kostenlos');
  assert.equal(plain(formatPriceRange(2900, 2900)), '29 €');
  assert.equal(plain(formatPriceRange(8900, 13900)), '89–139 €');
  assert.equal(plain(formatPriceRange(2900, null)), 'ab 29 €');
});

test('durations and dates', () => {
  assert.equal(formatDuration(45), '45 Min.');
  assert.equal(formatDuration(120), '2 Std.');
  assert.equal(formatDuration(135), '2 Std. 15 Min.');
  assert.equal(daysUntil('2026-11-05', '2026-10-26'), 10);
  assert.equal(daysUntil('2026-10-14', '2026-10-26'), -12);
  assert.equal(formatDateDE('2026-03-09'), '09.03.2026');
});

test('phone numbers normalize to E.164 for customer matching', () => {
  assert.equal(normalizePhone('0151 234 5678'), '+491512345678');
  assert.equal(normalizePhone('+49 (151) 2345678'), '+491512345678');
  assert.equal(normalizePhone('0049 151 2345678'), '+491512345678');
  assert.equal(normalizePhone('+48 601 234 567'), '+48601234567');
});

test('license plates compare regardless of spacing and case', () => {
  assert.equal(formatLicensePlate(' bs-ab  123 '), 'BS-AB 123');
  assert.equal(plateKey('BS-AB 123'), plateKey('bs ab123'));
});

test('feature flags: plan defaults plus overrides in both directions', () => {
  assert.ok(!PLAN_FEATURES.site_only.includes('werkplan_dashboard'));
  assert.ok(PLAN_FEATURES.ai.includes('ai_chat'));
  const basicWithChat = resolveFeatures('basic', [{ feature: 'ai_chat', enabled: true }]);
  assert.ok(basicWithChat.has('ai_chat'));
  const aiWithoutPhone = resolveFeatures('ai', [{ feature: 'ai_phone', enabled: false }, { feature: 'bogus', enabled: true }]);
  assert.ok(!aiWithoutPhone.has('ai_phone'));
  assert.ok(!aiWithoutPhone.has('bogus' as never));
});
