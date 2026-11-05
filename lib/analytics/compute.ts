import { addDays, timeToMinutes, utcToZoned } from "@/lib/scheduling/time";

/**
 * Workshop analytics from plain rows – pure, so the figures are testable
 * and the same numbers feed the dashboard and the AI digest (which only
 * ever sees these aggregates, never names or plates).
 */

export type AnalyticsJob = {
  startsAt: Date;
  durationMinutes: number;
  mechanicId: string | null;
  bayId: string | null;
  status: string;
  source: string;
  noShow: boolean;
  category: string | null;
  revenueMinCents: number;
};

export type AnalyticsInput = {
  from: string; // YYYY-MM-DD, local, inclusive
  to: string; // inclusive
  timezone: string;
  jobs: AnalyticsJob[];
  mechanics: { id: string; name: string; shifts: { weekday: number; start: string; end: string }[] }[];
  bays: { id: string; name: string }[];
  hours: { weekday: number; open: string; close: string }[];
  findings: { status: string; urgency: string; priceMinCents: number | null }[];
};

export type Analytics = {
  heatmap: { weekday: number; hour: number; pct: number; bookedMinutes: number; availableMinutes: number }[];
  hoursShown: number[];
  weekdaysShown: number[];
  byWeekday: { weekday: number; pct: number }[];
  mechanics: { id: string; name: string; bookedHours: number; capacityHours: number; pct: number }[];
  bays: { id: string; name: string; pct: number; bookedHours: number }[];
  revenueByCategory: { category: string; cents: number; jobs: number }[];
  totals: { appointments: number; completed: number; revenueMinCents: number; utilizationPct: number };
  noShows: { count: number; base: number; pct: number };
  sources: { source: string; count: number; pct: number }[];
  approvals: { sent: number; approved: number; declined: number; open: number; pct: number; approvedRevenueMinCents: number };
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

/** Minutes of [start, end) (local minutes of day) per hour bucket. */
function spread(target: Map<number, number>, startMin: number, endMin: number) {
  for (let m = startMin; m < endMin; ) {
    const hour = Math.floor(m / 60);
    const next = Math.min(endMin, (hour + 1) * 60);
    target.set(hour, (target.get(hour) ?? 0) + (next - m));
    m = next;
  }
}

export function computeAnalytics(input: AnalyticsInput): Analytics {
  const key = (wd: number, h: number) => wd * 100 + h;
  const booked = new Map<number, number>();
  const available = new Map<number, number>();
  const mechBooked = new Map<string, number>();
  const mechCapacity = new Map<string, number>();
  const bayBooked = new Map<string, number>();
  let openMinutes = 0;

  // Capacity: every day in range × each mechanic's shift windows.
  for (let day = input.from; day <= input.to; day = addDays(day, 1)) {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay() || 7;
    for (const h of input.hours.filter((x) => x.weekday === weekday)) openMinutes += timeToMinutes(h.close) - timeToMinutes(h.open);
    for (const m of input.mechanics) {
      for (const s of m.shifts.filter((x) => x.weekday === weekday)) {
        const a = timeToMinutes(s.start);
        const b = timeToMinutes(s.end);
        mechCapacity.set(m.id, (mechCapacity.get(m.id) ?? 0) + (b - a));
        const buckets = new Map<number, number>();
        spread(buckets, a, b);
        for (const [hour, min] of buckets) available.set(key(weekday, hour), (available.get(key(weekday, hour)) ?? 0) + min);
      }
    }
  }

  const active = input.jobs.filter((j) => j.status !== "storniert");
  for (const j of active) {
    const local = utcToZoned(j.startsAt, input.timezone);
    const start = local.minutes;
    const end = start + j.durationMinutes;
    if (j.mechanicId) {
      const buckets = new Map<number, number>();
      spread(buckets, start, end);
      for (const [hour, min] of buckets) booked.set(key(local.weekday, hour), (booked.get(key(local.weekday, hour)) ?? 0) + min);
      mechBooked.set(j.mechanicId, (mechBooked.get(j.mechanicId) ?? 0) + j.durationMinutes);
    }
    if (j.bayId) bayBooked.set(j.bayId, (bayBooked.get(j.bayId) ?? 0) + j.durationMinutes);
  }

  const cells = [...available.keys()].map((k) => ({ weekday: Math.floor(k / 100), hour: k % 100 }));
  const weekdaysShown = [...new Set(cells.map((c) => c.weekday))].sort();
  const hoursShown = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b);
  const heatmap = weekdaysShown.flatMap((weekday) =>
    hoursShown.map((hour) => {
      const avail = available.get(key(weekday, hour)) ?? 0;
      const b = booked.get(key(weekday, hour)) ?? 0;
      return { weekday, hour, bookedMinutes: b, availableMinutes: avail, pct: Math.min(100, pct(b, avail)) };
    })
  );
  const byWeekday = weekdaysShown.map((weekday) => {
    const row = heatmap.filter((c) => c.weekday === weekday);
    return { weekday, pct: Math.min(100, pct(row.reduce((s, c) => s + c.bookedMinutes, 0), row.reduce((s, c) => s + c.availableMinutes, 0))) };
  });

  const completed = input.jobs.filter((j) => j.status === "fertig" || j.status === "abgeholt");
  const revenue = new Map<string, { cents: number; jobs: number }>();
  for (const j of completed) {
    const c = j.category ?? "sonstiges";
    const r = revenue.get(c) ?? { cents: 0, jobs: 0 };
    revenue.set(c, { cents: r.cents + j.revenueMinCents, jobs: r.jobs + 1 });
  }

  // No-show rate: of appointments that were due (started, not cancelled in advance).
  const noShowCount = input.jobs.filter((j) => j.noShow).length;
  const due = completed.length + noShowCount + input.jobs.filter((j) => j.status !== "storniert" && j.status !== "fertig" && j.status !== "abgeholt").length;

  const sourceCounts = new Map<string, number>();
  for (const j of input.jobs) sourceCounts.set(j.source, (sourceCounts.get(j.source) ?? 0) + 1);

  const decidable = input.findings.filter((f) => f.urgency !== "green" && f.status !== "draft" && f.status !== "withdrawn");
  const approved = decidable.filter((f) => f.status === "approved");
  const declined = decidable.filter((f) => f.status === "declined");

  const totalBooked = [...booked.values()].reduce((a, b) => a + b, 0);
  const totalAvailable = [...available.values()].reduce((a, b) => a + b, 0);

  return {
    heatmap,
    hoursShown,
    weekdaysShown,
    byWeekday,
    mechanics: input.mechanics.map((m) => ({
      id: m.id,
      name: m.name,
      bookedHours: Math.round(((mechBooked.get(m.id) ?? 0) / 60) * 10) / 10,
      capacityHours: Math.round(((mechCapacity.get(m.id) ?? 0) / 60) * 10) / 10,
      pct: Math.min(100, pct(mechBooked.get(m.id) ?? 0, mechCapacity.get(m.id) ?? 0)),
    })),
    bays: input.bays.map((b) => ({
      id: b.id,
      name: b.name,
      bookedHours: Math.round(((bayBooked.get(b.id) ?? 0) / 60) * 10) / 10,
      pct: Math.min(100, pct(bayBooked.get(b.id) ?? 0, openMinutes)),
    })),
    revenueByCategory: [...revenue.entries()].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.cents - a.cents),
    totals: {
      appointments: input.jobs.length,
      completed: completed.length,
      revenueMinCents: completed.reduce((s, j) => s + j.revenueMinCents, 0),
      utilizationPct: Math.min(100, pct(totalBooked, totalAvailable)),
    },
    noShows: { count: noShowCount, base: due, pct: pct(noShowCount, due) },
    sources: [...sourceCounts.entries()]
      .map(([source, count]) => ({ source, count, pct: pct(count, input.jobs.length) }))
      .sort((a, b) => b.count - a.count),
    approvals: {
      sent: decidable.length,
      approved: approved.length,
      declined: declined.length,
      open: decidable.filter((f) => f.status === "sent").length,
      pct: pct(approved.length, approved.length + declined.length),
      approvedRevenueMinCents: approved.reduce((s, f) => s + (f.priceMinCents ?? 0), 0),
    },
  };
}
