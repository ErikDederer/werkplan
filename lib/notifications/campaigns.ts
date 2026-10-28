import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  campaignRuns,
  communicationConsents,
  customers,
  jobs,
  notifications,
  vehicles,
  workshopFeatures,
  workshops,
  type NotificationPayload,
} from "@/lib/db/schema";
import { resolveFeatures } from "@/lib/domain/features";
import { normalizePhone } from "@/lib/domain/contact";
import { parseWorkshopSettings, type CampaignSettings } from "@/lib/domain/workshop-settings";
import { utcToZoned } from "@/lib/scheduling/time";
import { activeTyreSeason, addDaysIso, serviceDue, type SeasonWindow } from "./campaign-rules";
import type { CampaignKind, NotificationEvent } from "./events";
import { chooseChannel } from "./policy";

/**
 * Revenue campaigns: HU due, tyre season, maintenance due. A run finds the
 * audience, keeps only customers with a marketing opt-in on one of the
 * campaign's channels, and enqueues one message each. Dedupe keys make
 * runs idempotent: the daily schedule and a manual "Jetzt senden" never
 * message anyone twice for the same occasion.
 */

export type CampaignCandidate = {
  customerId: string;
  vehicleId: string | null;
  customerName: string;
  vehicle: string;
  licensePlate: string | null;
  /** Why this customer is in the audience, e.g. "HU fällig 12/2026". */
  detail: string;
  dedupeKey: string;
  payload: NotificationPayload;
  /** Marketing opt-in on one of the campaign channels and not unsubscribed. */
  reachable: boolean;
};

export type CampaignAudience = { candidates: CampaignCandidate[]; season?: SeasonWindow | null };

const EVENT: Record<CampaignKind, NotificationEvent> = {
  hu: "campaign_hu",
  tyres: "campaign_tyres",
  service: "campaign_service",
};

const monthYear = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dateDe = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Customers with an appointment for this kind of work already booked are left out. */
async function customersWithUpcoming(db: Db, workshopId: string, slugs: string[], since: Date): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ customerId: jobs.customerId, vehicleId: jobs.vehicleId })
    .from(jobs)
    .where(
      and(
        eq(jobs.workshopId, workshopId),
        ne(jobs.status, "storniert"),
        inArray(jobs.serviceType, slugs),
        gte(jobs.startsAt, since)
      )
    );
  return new Set(rows.flatMap((r) => [r.customerId, r.vehicleId]).filter((x): x is string => !!x));
}

export async function findCampaignAudience(
  db: Db,
  workshop: typeof workshops.$inferSelect,
  kind: CampaignKind,
  now = new Date()
): Promise<CampaignAudience> {
  const cfg = parseWorkshopSettings(workshop.settings).campaigns;
  const today = utcToZoned(now, workshop.timezone).date;
  const base = db
    .select({
      vehicleId: vehicles.id,
      customerId: customers.id,
      customerName: customers.name,
      email: customers.email,
      phone: customers.phone,
      optedOut: customers.optedOutChannels,
      make: vehicles.make,
      model: vehicles.model,
      plate: vehicles.licensePlate,
      nextHuDate: vehicles.nextHuDate,
      mileageKm: vehicles.mileageKm,
      lastServiceDate: vehicles.lastServiceDate,
      lastServiceKm: vehicles.lastServiceKm,
      vehicleUpdatedAt: vehicles.updatedAt,
      vehicleCreatedAt: vehicles.createdAt,
    })
    .from(vehicles)
    .innerJoin(customers, eq(customers.id, vehicles.customerId));

  type Row = Awaited<typeof base>[number];
  let picked: { row: Row; detail: string; dedupeKey: string; payload: NotificationPayload }[] = [];
  let season: SeasonWindow | null | undefined;

  if (kind === "hu") {
    const rows = await base.where(
      and(
        eq(vehicles.workshopId, workshop.id),
        isNotNull(vehicles.nextHuDate),
        sql`${vehicles.nextHuDate} between ${today}::date and ${addDaysIso(today, cfg.hu.leadDays)}::date`
      )
    );
    const booked = await customersWithUpcoming(db, workshop.id, ["hu-au", "hu-au-vorbereitung"], now);
    picked = rows
      .filter((r) => !booked.has(r.vehicleId))
      .map((row) => ({
        row,
        detail: `HU fällig ${monthYear(row.nextHuDate!)}`,
        dedupeKey: `hu:${row.vehicleId}:${row.nextHuDate}`,
        payload: { huDate: row.nextHuDate!, serviceSlug: "hu-au" },
      }));
  }

  if (kind === "tyres") {
    season = activeTyreSeason(today, cfg.tyres);
    if (season) {
      const rows = await base.where(eq(vehicles.workshopId, workshop.id)).orderBy(customers.id, vehicles.createdAt);
      // Already changed (or booked) this season → no reminder.
      const done = await customersWithUpcoming(
        db, workshop.id, ["reifenwechsel", "reifenmontage"], new Date(`${addDaysIso(season.start, -30)}T00:00:00Z`)
      );
      const seen = new Set<string>();
      const s = season;
      picked = rows
        .filter((r) => !done.has(r.customerId) && !seen.has(r.customerId) && seen.add(r.customerId))
        .map((row) => ({
          row,
          detail: s.season === "spring" ? "Sommerreifen" : "Winterreifen",
          dedupeKey: `tyres:${row.customerId}:${s.start.slice(0, 4)}-${s.season}`,
          payload: { season: s.season, serviceSlug: cfg.tyres.serviceSlug },
        }));
    }
  }

  if (kind === "service") {
    const rows = await base.where(and(eq(vehicles.workshopId, workshop.id), isNotNull(vehicles.lastServiceDate)));
    const booked = await customersWithUpcoming(db, workshop.id, ["inspektion", "oelwechsel"], now);
    picked = rows.flatMap((row) => {
      if (booked.has(row.vehicleId)) return [];
      const due = serviceDue(
        {
          lastServiceDate: row.lastServiceDate,
          lastServiceKm: row.lastServiceKm,
          mileageKm: row.mileageKm,
          mileageDate: utcToZoned(row.vehicleUpdatedAt, workshop.timezone).date,
        },
        today,
        cfg.service
      );
      if (!due.due) return [];
      const detail =
        due.reason === "km"
          ? `ca. ${due.estimatedKmSince!.toLocaleString("de-DE")} km seit Inspektion`
          : `letzte Inspektion ${dateDe(row.lastServiceDate!)}`;
      return [{
        row,
        detail,
        dedupeKey: `service:${row.vehicleId}:${row.lastServiceDate}`,
        payload: { lastServiceDate: row.lastServiceDate!, serviceSlug: cfg.service.serviceSlug },
      }];
    });
  }

  // Reachability: marketing consent on one of the campaign channels.
  const customerIds = [...new Set(picked.map((p) => p.row.customerId))];
  const consentRows = customerIds.length
    ? await db
        .select({ customerId: communicationConsents.customerId, channel: communicationConsents.channel, purpose: communicationConsents.purpose })
        .from(communicationConsents)
        .where(and(inArray(communicationConsents.customerId, customerIds), isNull(communicationConsents.revokedAt)))
    : [];
  const consents = new Map<string, Set<string>>();
  for (const c of consentRows) {
    const set = consents.get(c.customerId) ?? new Set<string>();
    set.add(`${c.channel}:${c.purpose}`);
    consents.set(c.customerId, set);
  }
  const channels = cfg[kind].channels;

  return {
    season,
    candidates: picked.map(({ row, detail, dedupeKey, payload }) => ({
      customerId: row.customerId,
      vehicleId: row.vehicleId,
      customerName: row.customerName,
      vehicle: `${row.make} ${row.model}`,
      licensePlate: row.plate,
      detail,
      dedupeKey,
      payload,
      reachable: chooseChannel(channels, "marketing", {
        email: row.email,
        phone: row.phone ? normalizePhone(row.phone) : null,
        optedOut: row.optedOut,
        consents: consents.get(row.customerId) ?? new Set(),
      }).ok,
    })),
  };
}

export type CampaignRunResult = { runId: string | null; audience: number; enqueued: number };

/** Enqueues the reachable audience. Already-messaged occasions are skipped by dedupe key. */
export async function runCampaign(
  db: Db,
  input: { workshopId: string; kind: CampaignKind; trigger: "schedule" | "manual"; userId?: string | null; now?: Date }
): Promise<CampaignRunResult> {
  const now = input.now ?? new Date();
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, input.workshopId));
  if (!workshop) throw new Error("Werkstatt nicht gefunden.");
  const settings = parseWorkshopSettings(workshop.settings);
  if (!settings.campaigns[input.kind].enabled) return { runId: null, audience: 0, enqueued: 0 };

  const { candidates } = await findCampaignAudience(db, workshop, input.kind, now);
  const reachable = candidates.filter((c) => c.reachable);
  if (input.trigger === "schedule" && reachable.length === 0) return { runId: null, audience: 0, enqueued: 0 };

  const [run] = await db
    .insert(campaignRuns)
    .values({ workshopId: workshop.id, campaign: input.kind, trigger: input.trigger, audience: reachable.length, triggeredBy: input.userId ?? null })
    .returning({ id: campaignRuns.id });

  const inserted = reachable.length
    ? await db
        .insert(notifications)
        .values(
          reachable.map((c) => ({
            workshopId: workshop.id,
            customerId: c.customerId,
            vehicleId: c.vehicleId,
            event: EVENT[input.kind],
            dedupeKey: c.dedupeKey,
            scheduledFor: now,
            payload: { ...c.payload, campaignRunId: run.id },
          }))
        )
        .onConflictDoNothing()
        .returning({ id: notifications.id })
    : [];

  await db.update(campaignRuns).set({ enqueued: inserted.length }).where(eq(campaignRuns.id, run.id));
  return { runId: run.id, audience: reachable.length, enqueued: inserted.length };
}

/** Daily: every workshop with the campaigns feature, every enabled campaign. */
export async function runScheduledCampaigns(db: Db, now = new Date()) {
  const all = await db.select().from(workshops);
  const overrides = await db.select().from(workshopFeatures);
  const results: { workshopId: string; kind: CampaignKind; enqueued: number }[] = [];
  for (const w of all) {
    const features = resolveFeatures(w.plan, overrides.filter((o) => o.workshopId === w.id));
    if (!features.has("campaigns")) continue;
    const cfg: CampaignSettings = parseWorkshopSettings(w.settings).campaigns;
    for (const kind of ["hu", "tyres", "service"] as const) {
      if (!cfg[kind].enabled) continue;
      const r = await runCampaign(db, { workshopId: w.id, kind, trigger: "schedule", now });
      results.push({ workshopId: w.id, kind, enqueued: r.enqueued });
    }
  }
  return results;
}
