import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseChannel, quietHoursDelay, retryDelayMinutes, type Reachability } from "../lib/notifications/policy";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_KEYS,
  TEMPLATE_PLACEHOLDERS,
  invalidPlaceholders,
  placeholdersIn,
  renderTemplate,
  templateKeyFor,
} from "../lib/notifications/templates";
import { purposeOf, respectsQuietHours } from "../lib/notifications/events";
import { parseWorkshopSettings } from "../lib/domain/workshop-settings";

const who = (over: Partial<Reachability> = {}): Reachability => ({
  email: "kunde@example.de",
  phone: "+491701234567",
  optedOut: [],
  consents: new Set(),
  ...over,
});

test("transactional e-mail needs no opt-in, SMS does", () => {
  assert.deepEqual(chooseChannel(["sms", "email"], "transactional", who()), {
    ok: true, channel: "email", recipient: "kunde@example.de",
  });
  assert.deepEqual(
    chooseChannel(["sms", "email"], "transactional", who({ consents: new Set(["sms:transactional"]) })),
    { ok: true, channel: "sms", recipient: "+491701234567" }
  );
});

test("marketing needs an opt-in on every channel, including e-mail", () => {
  assert.deepEqual(chooseChannel(["email", "sms"], "marketing", who()), { ok: false, reason: "no_consent" });
  assert.equal(
    chooseChannel(["email", "sms"], "marketing", who({ consents: new Set(["sms:marketing"]) })).ok,
    true
  );
  // A transactional opt-in doesn't cover marketing.
  assert.equal(chooseChannel(["sms"], "marketing", who({ consents: new Set(["sms:transactional"]) })).ok, false);
});

test("an unsubscribed channel beats consent, and the reason is reported", () => {
  const r = chooseChannel(["email"], "transactional", who({ optedOut: ["email"] }));
  assert.deepEqual(r, { ok: false, reason: "opted_out" });
  const fallback = chooseChannel(["email", "sms"], "transactional", who({
    optedOut: ["email"], consents: new Set(["sms:transactional"]),
  }));
  assert.equal(fallback.ok && fallback.channel, "sms");
  assert.deepEqual(chooseChannel(["email"], "transactional", who({ email: null })), { ok: false, reason: "no_contact" });
});

test("quiet hours push scheduled messages to the next morning (Berlin)", () => {
  const quiet = { start: "20:00", end: "08:00" };
  // 21:30 CET → 08:00 next day CET = 07:00Z
  assert.equal(quietHoursDelay(new Date("2026-11-10T20:30:00Z"), "Europe/Berlin", quiet)?.toISOString(), "2026-11-11T07:00:00.000Z");
  // 06:15 CET → 08:00 same day
  assert.equal(quietHoursDelay(new Date("2026-11-10T05:15:00Z"), "Europe/Berlin", quiet)?.toISOString(), "2026-11-10T07:00:00.000Z");
  // 12:00 → send now
  assert.equal(quietHoursDelay(new Date("2026-11-10T11:00:00Z"), "Europe/Berlin", quiet), null);
  // Summer time: 07:30 CEST → 08:00 CEST = 06:00Z
  assert.equal(quietHoursDelay(new Date("2026-07-01T05:30:00Z"), "Europe/Berlin", quiet)?.toISOString(), "2026-07-01T06:00:00.000Z");
});

test("event rules: campaigns are marketing and wait for daytime, status updates don't", () => {
  assert.equal(purposeOf("campaign_hu"), "marketing");
  assert.equal(purposeOf("reminder"), "transactional");
  assert.equal(respectsQuietHours("campaign_tyres"), true);
  assert.equal(respectsQuietHours("ready_for_pickup"), false);
  assert.deepEqual([1, 2, 3, 4, 5].map(retryDelayMinutes), [2, 4, 8, 16, 16]);
});

test("every built-in template exists in DE and EN and uses only its allowed placeholders", () => {
  for (const key of TEMPLATE_KEYS) {
    for (const lang of ["de", "en"] as const) {
      for (const channel of ["email", "sms"] as const) {
        const t = DEFAULT_TEMPLATES[key][lang][channel];
        assert.ok(t.body.length > 20, `${key}/${lang}/${channel} has text`);
        assert.equal(channel === "email", Boolean(t.subject), `${key}/${lang}/${channel} subject only for e-mail`);
        assert.deepEqual(invalidPlaceholders(key, `${t.subject ?? ""} ${t.body}`), [], `${key}/${lang}/${channel}`);
      }
      // DE and EN carry the same information.
      const de = DEFAULT_TEMPLATES[key].de.email;
      const en = DEFAULT_TEMPLATES[key].en.email;
      assert.deepEqual(placeholdersIn(de.body), placeholdersIn(en.body), `${key} DE/EN placeholders`);
    }
  }
  assert.ok(TEMPLATE_PLACEHOLDERS.reminder.includes("termin_link"));
});

test("SMS templates stay within two segments with typical values", () => {
  const vars = {
    werkstatt: "Autowerkstatt Nord", kunde: "Thomas Bergmann", datum: "29.10.2026", uhrzeit: "08:00",
    leistung: "Ölwechsel inkl. Filter", fahrzeug: "VW Golf", kennzeichen: "BS-TB 412",
    termin_link: "https://werkplan.vercel.app/t/" + "x".repeat(46),
    buchungs_link: "https://werkplan.vercel.app/r/" + "x".repeat(46),
    bewertungs_link: "https://werkplan.vercel.app/r/" + "x".repeat(46),
    hu_monat: "Dezember 2026",
  };
  for (const key of TEMPLATE_KEYS) {
    const text = renderTemplate(DEFAULT_TEMPLATES[key].de.sms.body, vars);
    assert.ok(text.length <= 306, `${key}: ${text.length} chars`);
  }
});

test("rendering fills placeholders, blanks unknown ones and tidies whitespace", () => {
  assert.equal(renderTemplate("Hallo {{kunde}},\n\n\n\n{{gibtsnicht}}Termin {{ datum }}", { kunde: "Anna", datum: "01.12." }),
    "Hallo Anna,\n\nTermin 01.12.");
  assert.equal(templateKeyFor("campaign_tyres", { season: "spring" }), "campaign_tyres_spring");
  assert.equal(templateKeyFor("campaign_tyres", { season: "autumn" }), "campaign_tyres_autumn");
  assert.equal(templateKeyFor("reminder", {}), "reminder");
});

test("settings: partial notification settings keep defaults; a broken FAQ doesn't disable messages", () => {
  const s = parseWorkshopSettings({ notifications: { deliveryMode: "mock", events: { reminder: { enabled: false, channels: ["email"] } } } });
  assert.equal(s.notifications.deliveryMode, "mock");
  assert.equal(s.notifications.events.reminder.enabled, false);
  assert.equal(s.notifications.events.booking_confirmation.enabled, true);
  assert.equal(s.notifications.quietHours.start, "20:00");
  assert.equal(s.campaigns.hu.enabled, false);

  const broken = parseWorkshopSettings({ faq: "kaputt", notifications: { deliveryMode: "mock" } });
  assert.deepEqual(broken.faq, []);
  assert.equal(broken.notifications.deliveryMode, "mock");
});

import { activeTyreSeason, nextTyreSeasonStart, serviceDue } from "../lib/notifications/campaign-rules";

const tyres = { enabled: true, springStart: "03-20", autumnStart: "10-05", windowDays: 28, serviceSlug: "reifenwechsel", channels: ["email" as const] };

test("tyre season windows and the next start", () => {
  assert.deepEqual(activeTyreSeason("2026-10-28", tyres), { season: "autumn", start: "2026-10-05", end: "2026-11-01" });
  assert.equal(activeTyreSeason("2026-11-02", tyres), null);
  assert.equal(activeTyreSeason("2026-03-20", tyres)?.season, "spring");
  assert.deepEqual(nextTyreSeasonStart("2026-11-02", tyres), { season: "spring", start: "2027-03-20", end: "2027-04-16" });
  assert.equal(nextTyreSeasonStart("2026-05-01", tyres).start, "2026-10-05");
});

test("service due by time (two weeks early), by estimated km, never without history", () => {
  const cfg = { intervalMonths: 12, intervalKm: 15_000 };
  assert.deepEqual(serviceDue({ lastServiceDate: null, lastServiceKm: null, mileageKm: 90_000, mileageDate: "2026-10-01" }, "2026-10-28", cfg),
    { due: false, reason: null, estimatedKmSince: null });
  assert.equal(serviceDue({ lastServiceDate: "2025-11-10", lastServiceKm: null, mileageKm: null, mileageDate: null }, "2026-10-28", cfg).reason, "time");
  assert.equal(serviceDue({ lastServiceDate: "2025-12-01", lastServiceKm: null, mileageKm: null, mileageDate: null }, "2026-10-28", cfg).due, false);
  // 12,000 km in 5 months → ~28,800 km/year: due by km after 7 months.
  const km = serviceDue({ lastServiceDate: "2026-03-01", lastServiceKm: 40_000, mileageKm: 52_000, mileageDate: "2026-08-01" }, "2026-10-28", cfg);
  assert.equal(km.reason, "km");
  assert.ok(km.estimatedKmSince! > 18_000 && km.estimatedKmSince! < 20_000, String(km.estimatedKmSince));
  // No usable reading → German average (13,000/yr): not due after 8 months.
  assert.equal(serviceDue({ lastServiceDate: "2026-02-28", lastServiceKm: 40_000, mileageKm: 40_000, mileageDate: "2026-02-28" }, "2026-10-28", cfg).due, false);
});
