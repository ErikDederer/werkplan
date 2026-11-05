import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { aiDigests, notifications, workshops, type DigestRecommendation } from "@/lib/db/schema";
import { logAiAction } from "@/lib/ai/audit";
import { createChatModel, type ChatModel } from "@/lib/ai/model";
import { addDays } from "@/lib/scheduling/time";
import type { Analytics } from "./compute";
import { loadAnalytics } from "./load";

/**
 * Weekly AI digest (phase 8): the model gets only aggregates – percentages,
 * counts, sums per category/weekday, mechanics as "Mechaniker 1…n" – and
 * returns 3–5 concrete recommendations. Shown in the dashboard and sent by
 * e-mail through the outbox.
 */

const CATEGORY_DE: Record<string, string> = {
  wartung: "Wartung", reifen: "Reifen", bremsen: "Bremsen", pruefung: "HU/AU", klima: "Klima",
  diagnose: "Diagnose", motor: "Motor", fahrwerk: "Fahrwerk", elektrik: "Elektrik", karosserie: "Karosserie", sonstiges: "Sonstiges",
};
const WEEKDAY = ["", "Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const SOURCE_DE: Record<string, string> = { manual: "Manuell", website: "Website", ai_chat: "KI-Chat", phone: "Telefon", mobile: "App" };

/** Pure: the PII-free summary the model sees (unit-tested). */
export function digestAggregates(week: Analytics, previous: Analytics | null) {
  return {
    auslastungGesamtProzent: week.totals.utilizationPct,
    auslastungVorwocheProzent: previous?.totals.utilizationPct ?? null,
    auslastungNachWochentagProzent: Object.fromEntries(week.byWeekday.map((d) => [WEEKDAY[d.weekday], d.pct])),
    auslastungNachStundeProzent: Object.fromEntries(
      week.hoursShown.map((h) => {
        const cells = week.heatmap.filter((c) => c.hour === h);
        const avail = cells.reduce((s, c) => s + c.availableMinutes, 0);
        return [`${h}-${h + 1} Uhr`, avail ? Math.round((cells.reduce((s, c) => s + c.bookedMinutes, 0) / avail) * 100) : 0];
      })
    ),
    auslastungMechanikerProzent: week.mechanics.map((m, i) => ({ mechaniker: `Mechaniker ${i + 1}`, prozent: m.pct })),
    auslastungArbeitsplaetzeProzent: week.bays.map((b) => ({ platz: b.name, prozent: b.pct })),
    termine: week.totals.appointments,
    abgeschlossen: week.totals.completed,
    umsatzUntergrenzeEuro: Math.round(week.totals.revenueMinCents / 100),
    umsatzVorwocheEuro: previous ? Math.round(previous.totals.revenueMinCents / 100) : null,
    umsatzNachKategorieEuro: Object.fromEntries(week.revenueByCategory.map((r) => [CATEGORY_DE[r.category] ?? r.category, Math.round(r.cents / 100)])),
    nichterscheinenProzent: week.noShows.pct,
    nichterscheinenAnzahl: week.noShows.count,
    buchungsquellenProzent: Object.fromEntries(week.sources.map((s) => [SOURCE_DE[s.source] ?? s.source, s.pct])),
    zusatzarbeiten: {
      angefragt: week.approvals.sent,
      freigegeben: week.approvals.approved,
      abgelehnt: week.approvals.declined,
      freigabequoteProzent: week.approvals.pct,
    },
  };
}

const TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_digest",
  description: "Return 3 to 5 concrete recommendations for the coming week.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["recommendations"],
    properties: {
      recommendations: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "detail", "metric"],
          properties: {
            title: { type: "string", description: "German, max 60 characters, an action." },
            detail: { type: "string", description: "German, 1–3 sentences: what the figures show and what exactly to do." },
            metric: { type: "string", description: "The figure it is based on, e.g. 'Auslastung Do 38 %'." },
          },
        },
      },
    },
  },
};

const SYSTEM = `Du bist Berater für eine freie Kfz-Werkstatt in Deutschland. Du bekommst die Kennzahlen der letzten Woche (nur Aggregate).
Gib 3 bis 5 konkrete, umsetzbare Empfehlungen für die nächste Woche – z. B. Aktionen für schwach ausgelastete Tage oder Stunden (passende Leistungen aus den Kategorien nennen), Maßnahmen gegen Nichterscheinen, Personaleinsatz, Freigabequote, Buchungskanäle.
Regeln: Nur auf die gelieferten Zahlen stützen, keine Zahlen erfinden, keine Personen nennen, keine Rabatte über 20 % vorschlagen. Deutsch, Sie-Form nicht nötig, sachlich. Antwort nur über submit_digest.`;

export function weekStartOf(localDate: string): string {
  const wd = new Date(`${localDate}T12:00:00Z`).getUTCDay() || 7;
  return addDays(localDate, 1 - wd);
}

export async function generateDigest(
  db: Db,
  workshopId: string,
  weekStart: string,
  opts: { model?: ChatModel; send?: boolean } = {}
): Promise<typeof aiDigests.$inferSelect> {
  const week = await loadAnalytics(db, workshopId, weekStart, addDays(weekStart, 6));
  const prevStart = addDays(weekStart, -7);
  const previous = await loadAnalytics(db, workshopId, prevStart, addDays(prevStart, 6));
  const aggregates = digestAggregates(week, previous);
  const model = opts.model ?? createChatModel();

  let recommendations: DigestRecommendation[] = [];
  let status: "done" | "offline" | "failed" = "done";
  if (model.name === "offline") status = "offline";
  else {
    try {
      const r = await model.respond({
        system: SYSTEM,
        tools: [TOOL],
        messages: [{ role: "user", content: `Woche ab ${weekStart}:\n${JSON.stringify(aggregates, null, 1)}` }],
      });
      const call = r.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === TOOL.name);
      const raw = (call?.input as { recommendations?: DigestRecommendation[] } | undefined)?.recommendations ?? [];
      recommendations = raw
        .filter((x) => x.title && x.detail)
        .slice(0, 5)
        .map((x) => ({ title: x.title.slice(0, 80), detail: x.detail.slice(0, 600), metric: (x.metric ?? "").slice(0, 80) }));
      if (recommendations.length < 3) status = "failed";
    } catch (err) {
      console.error("[digest] model failed", err);
      status = "failed";
    }
  }
  await logAiAction(db, {
    workshopId, conversationId: null, channel: "system", action: "weekly_digest",
    status: status === "done" ? "executed" : "failed", input: { weekStart }, output: { recommendations: recommendations.length, status },
  });

  const [row] = await db
    .insert(aiDigests)
    .values({ workshopId, weekStart, aggregates, recommendations, status, model: model.name })
    .onConflictDoUpdate({
      target: [aiDigests.workshopId, aiDigests.weekStart],
      set: { aggregates, recommendations, status, model: model.name, createdAt: new Date() },
    })
    .returning();

  if (opts.send !== false && status === "done") {
    const [w] = await db.select({ email: workshops.email }).from(workshops).where(eq(workshops.id, workshopId));
    if (w?.email) {
      await db
        .insert(notifications)
        .values({
          workshopId,
          event: "weekly_digest",
          dedupeKey: `digest:${weekStart}`,
          payload: { email: w.email, digestId: row.id },
        })
        .onConflictDoNothing();
    }
  }
  return row;
}
