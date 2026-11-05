import { test } from "node:test";
import assert from "node:assert/strict";
import { computeAnalytics } from "@/lib/analytics/compute";

const base = {
  from: "2026-11-02", // Monday
  to: "2026-11-02",
  timezone: "Europe/Berlin",
  mechanics: [{ id: "m1", name: "A", shifts: [{ weekday: 1, start: "08:00", end: "12:00" }] }],
  bays: [{ id: "b1", name: "Hebebühne 1" }],
  hours: [{ weekday: 1, open: "08:00", close: "12:00" }],
  findings: [
    { status: "approved", urgency: "red", priceMinCents: 12900 },
    { status: "declined", urgency: "yellow", priceMinCents: 2900 },
    { status: "sent", urgency: "green", priceMinCents: null },
  ],
};

const job = (startsAt: string, minutes: number, extra: Partial<Parameters<typeof computeAnalytics>[0]["jobs"][number]> = {}) => ({
  startsAt: new Date(startsAt), durationMinutes: minutes, mechanicId: "m1", bayId: "b1", status: "abgeholt",
  source: "website", noShow: false, category: "bremsen", revenueMinCents: 10000, ...extra,
});

test("utilization per hour, mechanic and bay from shift capacity", () => {
  // 08:00–09:30 local (CET = UTC+1)
  const a = computeAnalytics({ ...base, jobs: [job("2026-11-02T07:00:00Z", 90)] });
  assert.equal(a.heatmap.find((c) => c.hour === 8)?.pct, 100);
  assert.equal(a.heatmap.find((c) => c.hour === 9)?.pct, 50);
  assert.equal(a.heatmap.find((c) => c.hour === 10)?.pct, 0);
  assert.equal(a.mechanics[0].pct, 37.5);
  assert.equal(a.bays[0].pct, 37.5);
  assert.equal(a.totals.utilizationPct, 37.5);
});

test("no-shows, sources, revenue and approval rate", () => {
  const a = computeAnalytics({
    ...base,
    jobs: [
      job("2026-11-02T07:00:00Z", 30),
      job("2026-11-02T08:00:00Z", 30, { status: "storniert", noShow: true, source: "phone" }),
      job("2026-11-02T09:00:00Z", 30, { status: "storniert", source: "phone" }),
      job("2026-11-02T10:00:00Z", 30, { category: "wartung", revenueMinCents: 8900, source: "ai_chat" }),
    ],
  });
  assert.deepEqual(a.noShows, { count: 1, base: 3, pct: 33.3 });
  assert.equal(a.sources[0].source, "phone");
  assert.equal(a.totals.revenueMinCents, 18900);
  assert.equal(a.revenueByCategory[0].category, "bremsen");
  assert.equal(a.approvals.pct, 50);
  assert.equal(a.approvals.approvedRevenueMinCents, 12900);
  assert.equal(a.approvals.sent, 2, "green findings need no decision");
});
