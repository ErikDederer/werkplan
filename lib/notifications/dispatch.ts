import "server-only";
import { and, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  aiDigests,
  communicationConsents,
  connectorDeliveries,
  customers,
  deposits,
  inspectionFindings,
  jobServices,
  jobs,
  notifications,
  services,
  vehicles,
  workshopFeatures,
  workshops,
} from "@/lib/db/schema";
import { resolveFeatures, type Feature } from "@/lib/domain/features";
import { parseWorkshopSettings, type WorkshopSettings } from "@/lib/domain/workshop-settings";
import { normalizePhone } from "@/lib/domain/contact";
import { getAdapter, PermanentDeliveryError } from "./channels";
import {
  campaignOf,
  DIRECT_EVENTS,
  isCampaignEvent,
  purposeOf,
  respectsQuietHours,
  type Channel,
  type NotificationEvent,
  type SkipReason,
} from "./events";
import { chooseChannel, MAX_ATTEMPTS, quietHoursDelay, retryDelayMinutes } from "./policy";
import { renderMessage, resolveTemplate } from "./render";
import { DEFAULT_TEMPLATES, renderTemplate } from "./templates";
import { appUrl } from "./links";
import { addDays } from "@/lib/scheduling/time";
import { bookingExport, EmailExportConnector, pushConnectors } from "@/lib/connectors";
import { canTranslate } from "./translate";

type NotificationRow = typeof notifications.$inferSelect;
type Workshop = typeof workshops.$inferSelect;

export type DispatchSummary = {
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  deferred: number;
};

type WorkshopContext = { workshop: Workshop; features: Set<Feature>; settings: WorkshopSettings };

/**
 * Sends everything that is due. Safe to run concurrently (rows are claimed
 * with FOR UPDATE SKIP LOCKED) and repeatedly (a claimed row is finished
 * exactly once; rows stuck in 'sending' for 10 minutes are reclaimed).
 * Called every minute by pg_cron via /api/internal/notifications/dispatch,
 * and right after staff actions for immediate feedback.
 */
export async function dispatchDueNotifications(
  db: Db,
  opts: {
    workshopId?: string;
    /** Only this customer's messages (tests, "resend" from the customer view). */
    customerId?: string;
    limit?: number;
    now?: Date;
    budgetMs?: number;
  } = {}
): Promise<DispatchSummary> {
  const started = Date.now();
  const summary: DispatchSummary = { processed: 0, sent: 0, skipped: 0, failed: 0, deferred: 0 };
  const cache = new Map<string, WorkshopContext | null>();

  while (Date.now() - started < (opts.budgetMs ?? 40_000)) {
    const batch = await claim(db, opts.limit ?? 25, opts.workshopId, opts.customerId);
    if (batch.length === 0) break;
    for (const row of batch) {
      summary.processed++;
      const outcome = await processOne(db, row, cache, opts.now ?? new Date());
      summary[outcome]++;
    }
  }
  return summary;
}

async function claim(db: Db, limit: number, workshopId?: string, customerId?: string): Promise<NotificationRow[]> {
  const scope = sql.join(
    [
      workshopId ? sql`and workshop_id = ${workshopId}` : sql``,
      customerId ? sql`and customer_id = ${customerId}` : sql``,
    ],
    sql` `
  );
  const claimed = await db.execute<{ id: string }>(sql`
    update notifications set status = 'sending', locked_at = now(), attempts = attempts + 1
    where id in (
      select id from notifications
      where ((status = 'queued' and scheduled_for <= now())
          or (status = 'sending' and locked_at < now() - interval '10 minutes'))
        ${scope}
      order by scheduled_for
      limit ${limit}
      for update skip locked)
    returning id`);
  const ids = [...claimed].map((r) => r.id);
  if (ids.length === 0) return [];
  return db.select().from(notifications).where(inArray(notifications.id, ids));
}

async function loadWorkshop(db: Db, id: string, cache: Map<string, WorkshopContext | null>) {
  if (cache.has(id)) return cache.get(id)!;
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, id));
  let ctx: WorkshopContext | null = null;
  if (workshop) {
    const overrides = await db
      .select({ feature: workshopFeatures.feature, enabled: workshopFeatures.enabled })
      .from(workshopFeatures)
      .where(eq(workshopFeatures.workshopId, id));
    ctx = {
      workshop,
      features: resolveFeatures(workshop.plan, overrides),
      settings: parseWorkshopSettings(workshop.settings),
    };
  }
  cache.set(id, ctx);
  return ctx;
}

type Outcome = "sent" | "skipped" | "failed" | "deferred";

async function finish(db: Db, id: string, values: Partial<typeof notifications.$inferInsert>) {
  await db
    .update(notifications)
    .set({ lockedAt: null, ...values })
    .where(eq(notifications.id, id));
}

async function skip(db: Db, row: NotificationRow, reason: SkipReason): Promise<Outcome> {
  await finish(db, row.id, { status: "skipped", skipReason: reason });
  return "skipped";
}

function preferenceFor(event: NotificationEvent, settings: WorkshopSettings): { enabled: boolean; channels: Channel[] } {
  if (isCampaignEvent(event)) return settings.campaigns[campaignOf(event)];
  return settings.notifications.events[event];
}

async function processOne(
  db: Db,
  row: NotificationRow,
  cache: Map<string, WorkshopContext | null>,
  now: Date
): Promise<Outcome> {
  try {
    const ctx = await loadWorkshop(db, row.workshopId, cache);
    if (!ctx) return skip(db, row, "feature_disabled");
    const { workshop, features, settings } = ctx;
    const event = row.event;

    const needed: Feature = isCampaignEvent(event)
      ? "campaigns"
      : event === "calendar_export" ? "calendar_connector"
      : event === "weekly_digest" ? "ai_digest"
      : "notifications";
    if (!features.has(needed)) return skip(db, row, "feature_disabled");
    const pref = preferenceFor(event, settings);
    if (!pref.enabled) return skip(db, row, "event_disabled");
    if (DIRECT_EVENTS.includes(event)) return sendDirect(db, row, ctx, pref.channels, now);
    if (!row.customerId) return skip(db, row, "no_customer");

    const [customer] = await db.select().from(customers).where(eq(customers.id, row.customerId));
    if (!customer) return skip(db, row, "no_customer");

    const [job] = row.jobId ? await db.select().from(jobs).where(eq(jobs.id, row.jobId)) : [];
    const stale = await isOutdated(db, row, job, customer.id, settings, now);
    if (stale) return skip(db, row, stale);

    if (respectsQuietHours(event)) {
      const later = quietHoursDelay(now, workshop.timezone, settings.notifications.quietHours);
      if (later) {
        await finish(db, row.id, { status: "queued", scheduledFor: later, attempts: Math.max(0, row.attempts - 1) });
        return "deferred";
      }
    }

    const consentRows = await db
      .select({ channel: communicationConsents.channel, purpose: communicationConsents.purpose })
      .from(communicationConsents)
      .where(and(eq(communicationConsents.customerId, customer.id), isNull(communicationConsents.revokedAt)));
    const choice = chooseChannel(pref.channels, purposeOf(event), {
      email: customer.email,
      phone: customer.phone ? normalizePhone(customer.phone) : null,
      optedOut: customer.optedOutChannels,
      consents: new Set(consentRows.map((c) => `${c.channel}:${c.purpose}`)),
    });
    if (!choice.ok) return skip(db, row, choice.reason);

    const vehicleId = row.vehicleId ?? job?.vehicleId ?? null;
    const [vehicle] = vehicleId
      ? await db
          .select({ make: vehicles.make, model: vehicles.model, licensePlate: vehicles.licensePlate })
          .from(vehicles)
          .where(eq(vehicles.id, vehicleId))
      : [];
    const serviceNames = job
      ? await db
          .select({ nameDe: services.nameDe, nameEn: services.nameEn })
          .from(jobServices)
          .innerJoin(services, eq(services.id, jobServices.serviceId))
          .where(eq(jobServices.jobId, job.id))
          .orderBy(jobServices.position)
      : [];

    const message = await renderMessage(db, {
      notificationId: row.id,
      event,
      payload: row.payload,
      channel: choice.channel,
      language: customer.preferredLanguage,
      translate: features.has("ai_translation") && canTranslate(),
      workshop,
      settings,
      customer: { id: customer.id, name: customer.name },
      job: job ?? null,
      vehicle: vehicle ?? null,
      services: serviceNames.length ? serviceNames : job ? [{ nameDe: job.serviceLabel, nameEn: job.serviceLabel }] : [],
    });

    const adapter = getAdapter(choice.channel, settings.notifications.deliveryMode);
    const content = {
      channel: choice.channel,
      recipient: choice.recipient,
      language: message.language,
      subject: message.subject,
      body: message.text,
      provider: adapter.provider,
    };

    try {
      const result = await adapter.send({
        to: choice.recipient,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
        fromName: workshop.name,
        replyTo: workshop.email,
        idempotencyKey: row.id,
        language: message.language,
      });
      await finish(db, row.id, {
        ...content,
        status: "sent",
        sentAt: new Date(),
        providerMessageId: result.providerMessageId,
        lastError: null,
      });
      return "sent";
    } catch (err) {
      const permanent = err instanceof PermanentDeliveryError || row.attempts >= MAX_ATTEMPTS;
      await finish(db, row.id, {
        ...content,
        status: permanent ? "failed" : "queued",
        lastError: err instanceof Error ? err.message.slice(0, 500) : String(err),
        scheduledFor: permanent ? row.scheduledFor : new Date(now.getTime() + retryDelayMinutes(row.attempts) * 60_000),
      });
      return permanent ? "failed" : "deferred";
    }
  } catch (err) {
    // Rendering or DB trouble: retry later like a provider error.
    console.error("[notifications] dispatch failed", row.id, err);
    const permanent = row.attempts >= MAX_ATTEMPTS;
    await finish(db, row.id, {
      status: permanent ? "failed" : "queued",
      lastError: err instanceof Error ? err.message.slice(0, 500) : String(err),
      scheduledFor: new Date(now.getTime() + retryDelayMinutes(row.attempts) * 60_000),
    });
    return permanent ? "failed" : "deferred";
  }
}

/** Has the situation changed since the message was enqueued? */
async function isOutdated(
  db: Db,
  row: NotificationRow,
  job: typeof jobs.$inferSelect | undefined,
  customerId: string,
  settings: WorkshopSettings,
  now: Date
): Promise<SkipReason | null> {
  const event = row.event;
  if (isCampaignEvent(event)) return null;
  if (!job) return "outdated";

  const sameTime = !row.payload.startsAt || new Date(row.payload.startsAt).getTime() === job.startsAt.getTime();
  switch (event) {
    case "booking_confirmation":
    case "booking_rescheduled":
    case "reminder":
      if (job.status === "storniert") return "job_cancelled";
      if (!sameTime) return "rescheduled";
      if (job.startsAt <= now) return "outdated";
      return null;
    case "booking_cancelled":
      return job.status === "storniert" ? null : "outdated";
    case "vehicle_received":
      return job.status === "storniert" ? "job_cancelled" : null;
    case "ready_for_pickup":
      return job.status === "fertig" ? null : "outdated";
    case "phone_chat_link":
    case "weekly_digest":
    case "calendar_export":
      return null;
    case "deposit_request": {
      if (job.status === "storniert") return "job_cancelled";
      const [d] = row.payload.depositId
        ? await db.select().from(deposits).where(eq(deposits.id, row.payload.depositId))
        : [];
      if (!d || d.status !== "pending") return "deposit_settled";
      row.payload = { ...row.payload, depositCents: d.amountCents };
      return null;
    }
    case "approval_request": {
      if (job.status === "storniert") return "job_cancelled";
      const [open] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(inspectionFindings)
        .where(and(eq(inspectionFindings.jobId, job.id), eq(inspectionFindings.status, "sent")));
      if (!open?.n) return "nothing_to_approve";
      row.payload = { ...row.payload, findingCount: open.n };
      return null;
    }
    case "review_request": {
      if (!settings.googleReviewUrl) return "no_review_url";
      const [recent] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.customerId, customerId),
            eq(notifications.event, "review_request"),
            eq(notifications.status, "sent"),
            ne(notifications.id, row.id),
            gte(notifications.sentAt, new Date(now.getTime() - 180 * 86_400_000))
          )
        )
        .limit(1);
      return recent ? "recently_asked" : null;
    }
  }
}

/**
 * Messages a caller asked for during a phone call (chat link): the number
 * comes from the payload, there may be no customer record. A number that
 * belongs to a customer who unsubscribed from SMS is still respected.
 */
async function sendDirect(
  db: Db,
  row: NotificationRow,
  ctx: WorkshopContext,
  channels: Channel[],
  now: Date
): Promise<Outcome> {
  const { workshop, settings, features } = ctx;
  let channel: Channel | undefined;
  let recipient: string | null = null;
  let vars: Record<string, string>;
  let language = "de";
  let subject: string | null = null;
  let text: string;

  if (row.event === "calendar_export") return exportBooking(db, row, ctx, now);

  if (row.event === "weekly_digest") {
    channel = channels.includes("email") ? "email" : undefined;
    recipient = row.payload.email ?? null;
    if (!channel || !recipient || !row.payload.digestId) return skip(db, row, "no_contact");
    const [digest] = await db.select().from(aiDigests).where(eq(aiDigests.id, row.payload.digestId));
    if (!digest || digest.recommendations.length === 0) return skip(db, row, "outdated");
    const de = (d: string) => d.split("-").reverse().join(".");
    vars = {
      werkstatt: workshop.name,
      woche: `${de(digest.weekStart)}–${de(addDays(digest.weekStart, 6))}`,
      empfehlungen: digest.recommendations.map((r, i) => `${i + 1}. ${r.title}\n   ${r.detail}${r.metric ? `\n   (${r.metric})` : ""}`).join("\n\n"),
      dashboard_link: `${appUrl()}/analytik`,
    };
    const t = DEFAULT_TEMPLATES.weekly_digest.de.email;
    subject = renderTemplate(t.subject ?? "", vars);
    text = renderTemplate(t.body, vars);
  } else {
    // phone_chat_link: SMS to the caller, who asked for it during the call.
    const phone = row.payload.phone ? normalizePhone(row.payload.phone) : null;
    channel = channels.find((c) => c === "sms" || c === "whatsapp");
    if (!phone || !channel) return skip(db, row, "no_contact");
    recipient = phone;
    const optedOut = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.workshopId, row.workshopId), sql`${channel} = any(${customers.optedOutChannels})`, sql`regexp_replace(${customers.phone}, '[^0-9+]', '', 'g') = ${phone.replace(/[^0-9+]/g, "")}`))
      .limit(1);
    if (optedOut.length) return skip(db, row, "opted_out");
    const resolved = await resolveTemplate(
      db, workshop.id, "phone_chat_link", "sms", row.payload.language ?? "de", features.has("ai_translation") && canTranslate()
    );
    language = resolved.language;
    vars = { werkstatt: workshop.name, werkstatt_telefon: workshop.phone ?? "", chat_link: row.payload.chatUrl ?? "" };
    text = renderTemplate(resolved.template.body, vars);
  }

  const adapter = getAdapter(channel, settings.notifications.deliveryMode);
  const content = { channel, recipient, language, subject, body: text, provider: adapter.provider };
  try {
    const result = await adapter.send({
      to: recipient, subject, text, fromName: workshop.name, replyTo: workshop.email, idempotencyKey: row.id, language,
    });
    await finish(db, row.id, { ...content, status: "sent", sentAt: new Date(), providerMessageId: result.providerMessageId, lastError: null });
    return "sent";
  } catch (err) {
    const permanent = err instanceof PermanentDeliveryError || row.attempts >= MAX_ATTEMPTS;
    await finish(db, row.id, {
      ...content,
      status: permanent ? "failed" : "queued",
      lastError: err instanceof Error ? err.message.slice(0, 500) : String(err),
      scheduledFor: permanent ? row.scheduledFor : new Date(now.getTime() + retryDelayMinutes(row.attempts) * 60_000),
    });
    return permanent ? "failed" : "deferred";
  }
}

/**
 * Calendar connectors: e-mail export with .ics (through the channel
 * adapter, so mock/live and retries work as for every message) and DMS
 * stubs. Every connector's outcome is logged in connector_deliveries.
 */
async function exportBooking(db: Db, row: NotificationRow, ctx: WorkshopContext, now: Date): Promise<Outcome> {
  const { workshop, settings } = ctx;
  const change = row.payload.change;
  if (!row.jobId || !change) return skip(db, row, "outdated");
  const booking = await bookingExport(db, workshop, row.jobId, change);
  if (!booking) return skip(db, row, "outdated");
  const connectorSettings = settings.connectors;
  const adapter = getAdapter("email", settings.notifications.deliveryMode);
  let sentContent: Partial<typeof notifications.$inferInsert> | null = null;
  const email = new EmailExportConnector(async (b) => {
    const to = connectorSettings.email.address;
    const result = await adapter.send({
      to,
      subject: b.summary,
      text: b.text,
      fromName: workshop.name,
      idempotencyKey: row.id,
      language: "de",
      attachments: [{ filename: `termin-${b.jobId.slice(0, 8)}.ics`, contentType: "text/calendar; charset=utf-8; method=" + (b.change === "cancelled" ? "CANCEL" : "REQUEST"), content: b.ics }],
    });
    sentContent = {
      channel: "email", recipient: to, language: "de", subject: b.summary, body: b.text,
      provider: adapter.provider, providerMessageId: result.providerMessageId,
    };
    return `${to}${adapter.provider === "mock" ? " (simuliert)" : ""}`;
  });
  const connectors = pushConnectors(connectorSettings, email);
  if (connectors.length === 0) return skip(db, row, "event_disabled");

  let failed: string | null = null;
  for (const c of connectors) {
    try {
      const r = await c.push(booking);
      await db.insert(connectorDeliveries).values({ workshopId: workshop.id, jobId: row.jobId, connector: c.kind, change, status: r.status, detail: r.detail });
    } catch (err) {
      failed = err instanceof Error ? err.message.slice(0, 300) : String(err);
      await db.insert(connectorDeliveries).values({ workshopId: workshop.id, jobId: row.jobId, connector: c.kind, change, status: "failed", detail: failed });
    }
  }
  if (sentContent) {
    await finish(db, row.id, { ...(sentContent as Partial<typeof notifications.$inferInsert>), status: "sent", sentAt: new Date(), lastError: null });
    return "sent";
  }
  if (failed) {
    const permanent = row.attempts >= MAX_ATTEMPTS;
    await finish(db, row.id, {
      status: permanent ? "failed" : "queued",
      lastError: failed,
      scheduledFor: new Date(now.getTime() + retryDelayMinutes(row.attempts) * 60_000),
    });
    return permanent ? "failed" : "deferred";
  }
  // Only DMS stubs configured: nothing went out by e-mail, the log says why.
  return skip(db, row, "event_disabled");
}
