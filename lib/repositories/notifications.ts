import "server-only";
import { and, desc, eq, gte, ilike, isNotNull, lt, or, sql } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { customers, jobs, notificationTemplates, notifications, workshops } from "@/lib/db/schema";
import {
  notificationSettingsSchema,
  parseWorkshopSettings,
  type NotificationSettings,
} from "@/lib/domain/workshop-settings";
import { isProviderConfigured } from "@/lib/notifications/channels";
import type { Channel, NotificationEvent, NotificationStatus } from "@/lib/notifications/events";
import {
  invalidPlaceholders,
  type TemplateChannel,
  type TemplateKey,
  type TemplateLanguage,
} from "@/lib/notifications/templates";

export type NotificationListItem = {
  id: string;
  event: NotificationEvent;
  status: NotificationStatus;
  channel: Channel | null;
  language: string | null;
  recipient: string | null;
  subject: string | null;
  body: string | null;
  skipReason: string | null;
  lastError: string | null;
  attempts: number;
  scheduledFor: string;
  sentAt: string | null;
  clickedAt: string | null;
  provider: string | null;
  customerName: string | null;
  licensePlate: string | null;
  jobId: string | null;
};

export type NotificationFilters = {
  status?: NotificationStatus;
  event?: NotificationEvent;
  search?: string;
  /** Pagination cursor: activity time of the last row shown. */
  before?: string;
};

const listColumns = {
  n: notifications,
  customerName: customers.name,
  licensePlate: jobs.licensePlate,
};

function toItem(row: { n: typeof notifications.$inferSelect; customerName: string | null; licensePlate: string | null }): NotificationListItem {
  const n = row.n;
  return {
    id: n.id,
    event: n.event,
    status: n.status,
    channel: n.channel,
    language: n.language,
    recipient: n.recipient,
    subject: n.subject,
    body: n.body,
    skipReason: n.skipReason,
    lastError: n.lastError,
    attempts: n.attempts,
    scheduledFor: n.scheduledFor.toISOString(),
    sentAt: n.sentAt?.toISOString() ?? null,
    clickedAt: n.clickedAt?.toISOString() ?? null,
    provider: n.provider,
    customerName: row.customerName,
    licensePlate: row.licensePlate,
    jobId: n.jobId,
  };
}

/** Postausgang: newest activity first (sent time, else planned time). */
export async function listNotifications(filters: NotificationFilters = {}, limit = 50): Promise<NotificationListItem[]> {
  const { db, workshopId } = await getStaffScope();
  const activity = sql`coalesce(${notifications.sentAt}, ${notifications.scheduledFor})`;
  const conditions = [eq(notifications.workshopId, workshopId)];
  if (filters.status) conditions.push(eq(notifications.status, filters.status));
  if (filters.event) conditions.push(eq(notifications.event, filters.event));
  if (filters.search) {
    const q = `%${filters.search}%`;
    conditions.push(or(ilike(customers.name, q), ilike(jobs.licensePlate, q), ilike(notifications.recipient, q))!);
  }
  const planned = filters.status === "queued";
  // Default view is history; planned messages are listed soonest first under "Geplant".
  if (!filters.status) conditions.push(sql`${activity} <= now()`);
  if (filters.before) conditions.push(planned ? sql`${activity} > ${filters.before}` : sql`${activity} < ${filters.before}`);

  const rows = await db
    .select(listColumns)
    .from(notifications)
    .leftJoin(customers, eq(customers.id, notifications.customerId))
    .leftJoin(jobs, eq(jobs.id, notifications.jobId))
    .where(and(...conditions))
    .orderBy(planned ? activity : desc(activity))
    .limit(limit);
  return rows.map(toItem);
}

export async function listNotificationsForJob(jobId: string): Promise<NotificationListItem[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select(listColumns)
    .from(notifications)
    .leftJoin(customers, eq(customers.id, notifications.customerId))
    .leftJoin(jobs, eq(jobs.id, notifications.jobId))
    .where(and(eq(notifications.workshopId, workshopId), eq(notifications.jobId, jobId)))
    .orderBy(sql`coalesce(${notifications.sentAt}, ${notifications.scheduledFor})`);
  return rows.map(toItem);
}

export type NotificationStats = {
  days: number;
  sent: number;
  failed: number;
  skipped: number;
  queued: number;
  byChannel: Record<Channel, number>;
  /** Reminders sent whose appointment the customer confirmed via link. */
  reminderConfirmRate: number | null;
  reviewClickRate: number | null;
  byEvent: { event: NotificationEvent; sent: number; skipped: number; failed: number }[];
};

export async function getNotificationStats(days = 30): Promise<NotificationStats> {
  const { db, workshopId } = await getStaffScope();
  const since = new Date(Date.now() - days * 86_400_000);
  const scope = and(eq(notifications.workshopId, workshopId), gte(notifications.scheduledFor, since));

  const grouped = await db
    .select({
      event: notifications.event,
      status: notifications.status,
      channel: notifications.channel,
      count: sql<number>`count(*)::int`,
      clicked: sql<number>`count(${notifications.clickedAt})::int`,
    })
    .from(notifications)
    .where(scope)
    .groupBy(notifications.event, notifications.status, notifications.channel);

  const [reminders] = await db
    .select({
      sent: sql<number>`count(*)::int`,
      confirmed: sql<number>`count(${jobs.customerConfirmedAt})::int`,
    })
    .from(notifications)
    .innerJoin(jobs, eq(jobs.id, notifications.jobId))
    .where(and(scope, eq(notifications.event, "reminder"), eq(notifications.status, "sent")));

  const stats: NotificationStats = {
    days, sent: 0, failed: 0, skipped: 0, queued: 0,
    byChannel: { email: 0, sms: 0, whatsapp: 0 },
    reminderConfirmRate: reminders?.sent ? reminders.confirmed / reminders.sent : null,
    reviewClickRate: null,
    byEvent: [],
  };
  const events = new Map<NotificationEvent, { sent: number; skipped: number; failed: number }>();
  let reviewSent = 0;
  let reviewClicked = 0;
  for (const g of grouped) {
    const e = events.get(g.event) ?? { sent: 0, skipped: 0, failed: 0 };
    if (g.status === "sent") {
      stats.sent += g.count;
      e.sent += g.count;
      if (g.channel) stats.byChannel[g.channel] += g.count;
      if (g.event === "review_request") {
        reviewSent += g.count;
        reviewClicked += g.clicked;
      }
    } else if (g.status === "failed") {
      stats.failed += g.count;
      e.failed += g.count;
    } else if (g.status === "skipped") {
      stats.skipped += g.count;
      e.skipped += g.count;
    } else if (g.status === "queued" || g.status === "sending") {
      stats.queued += g.count;
    }
    events.set(g.event, e);
  }
  stats.reviewClickRate = reviewSent ? reviewClicked / reviewSent : null;
  stats.byEvent = [...events.entries()].map(([event, v]) => ({ event, ...v })).sort((a, b) => b.sent - a.sent);
  return stats;
}

/** Failed or skipped message → try again now (e.g. after fixing a phone number). */
export async function retryNotification(id: string): Promise<void> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .update(notifications)
    .set({ status: "queued", scheduledFor: new Date(), attempts: 0, lastError: null, skipReason: null })
    .where(
      and(
        eq(notifications.id, id),
        eq(notifications.workshopId, workshopId),
        or(eq(notifications.status, "failed"), eq(notifications.status, "skipped"))
      )
    )
    .returning({ id: notifications.id });
  if (!row) throw new Error("Nachricht kann nicht erneut gesendet werden.");
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export type TemplateOverride = {
  key: TemplateKey;
  channel: TemplateChannel;
  language: TemplateLanguage;
  subject: string | null;
  body: string;
  updatedAt: string;
};

export async function listTemplateOverrides(): Promise<TemplateOverride[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db.select().from(notificationTemplates).where(eq(notificationTemplates.workshopId, workshopId));
  return rows.map((r) => ({
    key: r.event as TemplateKey,
    channel: r.channel,
    language: r.language,
    subject: r.subject,
    body: r.body,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function saveTemplate(input: {
  key: TemplateKey;
  channel: TemplateChannel;
  language: TemplateLanguage;
  subject: string | null;
  body: string;
}): Promise<void> {
  const { db, workshopId, staff } = await getStaffScope();
  const unknown = invalidPlaceholders(input.key, `${input.subject ?? ""} ${input.body}`);
  if (unknown.length) {
    throw new Error(`Unbekannte Platzhalter: ${unknown.map((p) => `{{${p}}}`).join(", ")}`);
  }
  await db
    .insert(notificationTemplates)
    .values({ workshopId, event: input.key, channel: input.channel, language: input.language,
      subject: input.channel === "email" ? input.subject : null, body: input.body, updatedBy: staff.userId })
    .onConflictDoUpdate({
      target: [notificationTemplates.workshopId, notificationTemplates.event, notificationTemplates.channel, notificationTemplates.language],
      set: { subject: input.channel === "email" ? input.subject : null, body: input.body, updatedBy: staff.userId, updatedAt: new Date() },
    });
}

export async function resetTemplate(key: TemplateKey, channel: TemplateChannel, language: TemplateLanguage) {
  const { db, workshopId } = await getStaffScope();
  await db
    .delete(notificationTemplates)
    .where(
      and(
        eq(notificationTemplates.workshopId, workshopId),
        eq(notificationTemplates.event, key),
        eq(notificationTemplates.channel, channel),
        eq(notificationTemplates.language, language)
      )
    );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type NotificationSettingsView = {
  notifications: NotificationSettings;
  googleReviewUrl: string | null;
  freeCancellationHours: number;
  providers: Record<Channel, boolean>;
};

export async function getNotificationSettings(): Promise<NotificationSettingsView> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const settings = parseWorkshopSettings(row?.settings);
  return {
    notifications: settings.notifications,
    googleReviewUrl: settings.googleReviewUrl ?? null,
    freeCancellationHours: settings.cancellationPolicy?.freeCancellationHours ?? 24,
    providers: { email: isProviderConfigured("email"), sms: isProviderConfigured("sms"), whatsapp: isProviderConfigured("whatsapp") },
  };
}

/** Writes the notifications section (and review URL) without touching other settings. */
export async function saveNotificationSettings(input: {
  notifications: NotificationSettings;
  googleReviewUrl: string | null;
}): Promise<void> {
  const { db, workshopId } = await getStaffScope();
  const notificationsValue = notificationSettingsSchema.parse(input.notifications);
  const review = input.googleReviewUrl ? new URL(input.googleReviewUrl).toString() : null;
  await db
    .update(workshops)
    .set({
      settings: sql`(${workshops.settings} - 'googleReviewUrl') || ${JSON.stringify({
        notifications: notificationsValue,
        ...(review ? { googleReviewUrl: review } : {}),
      })}::jsonb`,
    })
    .where(eq(workshops.id, workshopId));
}

/** Customers whose next message went nowhere because contact data is missing (for the overview). */
export async function countRecentSkips(days = 30): Promise<number> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        eq(notifications.workshopId, workshopId),
        eq(notifications.status, "skipped"),
        isNotNull(notifications.skipReason),
        gte(notifications.scheduledFor, new Date(Date.now() - days * 86_400_000)),
        lt(notifications.scheduledFor, new Date())
      )
    );
  return row?.n ?? 0;
}
