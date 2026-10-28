import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { campaignRuns, workshops } from "@/lib/db/schema";
import { campaignSettingsSchema, parseWorkshopSettings, type CampaignSettings } from "@/lib/domain/workshop-settings";
import { findCampaignAudience, type CampaignCandidate } from "@/lib/notifications/campaigns";
import { activeTyreSeason, nextTyreSeasonStart, type SeasonWindow } from "@/lib/notifications/campaign-rules";
import type { CampaignKind } from "@/lib/notifications/events";
import { utcToZoned } from "@/lib/scheduling/time";

export type CampaignStats = {
  sent: number;
  clicked: number;
  /** Customers who booked the campaign's service within 30 days after the message. */
  booked: number;
  /** Lower bound: minimum catalog price of those bookings. */
  revenueCents: number;
};

export type CampaignOverview = {
  kind: CampaignKind;
  settings: CampaignSettings[CampaignKind];
  audience: CampaignCandidate[];
  stats: CampaignStats;
  lastRun: { at: string; trigger: "schedule" | "manual"; enqueued: number } | null;
  season?: { active: SeasonWindow | null; next: SeasonWindow };
};

/** Services that count as "booked because of" each campaign. */
const ATTRIBUTED_SERVICES: Record<CampaignKind, string[]> = {
  hu: ["hu-au", "hu-au-vorbereitung"],
  tyres: ["reifenwechsel", "reifenmontage"],
  service: ["inspektion", "oelwechsel"],
};

async function statsFor(kind: CampaignKind, days: number): Promise<CampaignStats> {
  const { db, workshopId } = await getStaffScope();
  const event = `campaign_${kind}`;
  const slugs = sql.join(ATTRIBUTED_SERVICES[kind].map((s) => sql`${s}`), sql`, `);
  const rows = await db.execute<{ sent: number; clicked: number; booked: number; revenue: number }>(sql`
    with msgs as (
      select id, customer_id, sent_at, clicked_at from notifications
      where workshop_id = ${workshopId} and event = ${event} and status = 'sent'
        and sent_at >= now() - make_interval(days => ${days})
    ),
    bookings as (
      select distinct j.id, j.customer_id from msgs m
      join jobs j on j.customer_id = m.customer_id and j.workshop_id = ${workshopId}
        and j.status <> 'storniert'
        and j.created_at between m.sent_at and m.sent_at + interval '30 days'
        and exists (
          select 1 from job_services js join services s on s.id = js.service_id
          where js.job_id = j.id and s.slug in (${slugs}))
    )
    select
      (select count(*) from msgs)::int as sent,
      (select count(clicked_at) from msgs)::int as clicked,
      (select count(distinct customer_id) from bookings)::int as booked,
      coalesce((select sum(js.price_min_cents) from bookings b join job_services js on js.job_id = b.id), 0)::int as revenue`);
  const r = [...rows][0];
  return { sent: r?.sent ?? 0, clicked: r?.clicked ?? 0, booked: r?.booked ?? 0, revenueCents: r?.revenue ?? 0 };
}

export async function getCampaignOverview(): Promise<CampaignOverview[]> {
  const { db, workshopId } = await getStaffScope();
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, workshopId));
  const settings = parseWorkshopSettings(workshop.settings).campaigns;
  const today = utcToZoned(new Date(), workshop.timezone).date;

  return Promise.all(
    (["hu", "tyres", "service"] as const).map(async (kind) => {
      const [audience, stats, [last]] = await Promise.all([
        findCampaignAudience(db, workshop, kind),
        statsFor(kind, 90),
        db
          .select()
          .from(campaignRuns)
          .where(and(eq(campaignRuns.workshopId, workshopId), eq(campaignRuns.campaign, kind)))
          .orderBy(desc(campaignRuns.createdAt))
          .limit(1),
      ]);
      return {
        kind,
        settings: settings[kind],
        audience: audience.candidates,
        stats,
        lastRun: last ? { at: last.createdAt.toISOString(), trigger: last.trigger, enqueued: last.enqueued } : null,
        ...(kind === "tyres"
          ? { season: { active: activeTyreSeason(today, settings.tyres), next: nextTyreSeasonStart(today, settings.tyres) } }
          : {}),
      };
    })
  );
}

export async function saveCampaignSettings(kind: CampaignKind, value: unknown): Promise<void> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const current = parseWorkshopSettings(row?.settings).campaigns;
  const next = campaignSettingsSchema.parse({ ...current, [kind]: value });
  await db
    .update(workshops)
    .set({ settings: sql`${workshops.settings} || ${JSON.stringify({ campaigns: next })}::jsonb` })
    .where(eq(workshops.id, workshopId));
}
