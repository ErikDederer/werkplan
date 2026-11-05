import "server-only";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { jobServices, jobs, services, workshops, type ConnectorChange, type ConnectorKind } from "@/lib/db/schema";
import type { ConnectorSettings } from "@/lib/domain/workshop-settings";
import { buildCalendar, type IcsEvent } from "./ics";

/**
 * CalendarConnector (phase 9): how a booking leaves WerkPlan for the
 * workshop's own calendar or DMS.
 *
 *   ical             pull – signed feed URL (route /api/connectors/ical)
 *   email            push – e-mail with .ics per change, sent by the outbox
 *   pv_manager,
 *   wessels_mueller  push – stubs until the vendors' APIs are integrated
 *
 * Push connectors are run by the outbox dispatcher for 'calendar_export'
 * rows (enqueued by a jobs trigger), so retries and the send log are the
 * same as for every other message.
 */

export type BookingExport = {
  change: Exclude<ConnectorChange, "feed">;
  workshop: typeof workshops.$inferSelect;
  jobId: string;
  /** Single-event calendar for the change (attachment). */
  ics: string;
  summary: string;
  text: string;
};

export type PushResult = { status: "sent" | "skipped" | "failed" | "not_supported"; detail: string };

export interface CalendarConnector {
  readonly kind: ConnectorKind;
  push(booking: BookingExport): Promise<PushResult>;
}

/** Placeholder for a DMS whose API isn't integrated yet: logged, never silently dropped. */
export class DmsStubConnector implements CalendarConnector {
  constructor(readonly kind: "pv_manager" | "wessels_mueller") {}
  private static LABEL = { pv_manager: "PV:Manager (PV Automotive)", wessels_mueller: "Wessels+Müller" };
  async push(): Promise<PushResult> {
    return {
      status: "not_supported",
      detail: `${DmsStubConnector.LABEL[this.kind]}-Schnittstelle noch nicht angebunden – Termin per E-Mail/iCal übertragen`,
    };
  }
}

/** E-mail export: the actual send is done by the caller (outbox adapter). */
export class EmailExportConnector implements CalendarConnector {
  readonly kind = "email" as const;
  constructor(private send: (booking: BookingExport) => Promise<string>) {}
  async push(booking: BookingExport): Promise<PushResult> {
    const recipient = await this.send(booking);
    return { status: "sent", detail: recipient };
  }
}

export function pushConnectors(settings: ConnectorSettings, emailSend: EmailExportConnector | null): CalendarConnector[] {
  const list: CalendarConnector[] = [];
  if (settings.email.enabled && settings.email.address && emailSend) list.push(emailSend);
  if (settings.dms !== "none") list.push(new DmsStubConnector(settings.dms));
  return list;
}

type JobRow = typeof jobs.$inferSelect;

function eventFor(job: JobRow, workshop: typeof workshops.$inferSelect, serviceNames: string[]): IcsEvent {
  const address = [workshop.street, [workshop.postalCode, workshop.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    uid: `${job.id}@werkplan`,
    start: job.startsAt,
    end: job.endsAt,
    summary: `${serviceNames.join(", ") || job.serviceLabel} – ${job.licensePlate}`,
    description: [
      `Kunde: ${job.customerName}, Tel. ${job.customerPhone}`,
      `Fahrzeug: ${job.vehicleMake} ${job.vehicleModel} (${job.licensePlate})`,
      job.mileageKm ? `Kilometerstand: ${job.mileageKm} km` : null,
      job.vehicleHsn && job.vehicleTsn ? `HSN/TSN: ${job.vehicleHsn}/${job.vehicleTsn}` : null,
      `Quelle: ${{ website: "Website", ai_chat: "KI-Chat", phone: "KI-Telefon", manual: "WerkPlan", mobile: "App" }[job.source]}`,
      job.notes ? `Notiz: ${job.notes}` : null,
    ].filter(Boolean).join("\n"),
    location: address || workshop.name,
    cancelled: job.status === "storniert",
    sequence: Math.floor(job.updatedAt.getTime() / 1000) - 1_700_000_000,
    updatedAt: job.updatedAt,
  };
}

async function serviceNamesFor(db: Db, jobIds: string[]) {
  if (jobIds.length === 0) return new Map<string, string[]>();
  const rows = await db
    .select({ jobId: jobServices.jobId, name: services.nameDe })
    .from(jobServices)
    .innerJoin(services, eq(services.id, jobServices.serviceId))
    .where(inArray(jobServices.jobId, jobIds))
    .orderBy(jobServices.position);
  const map = new Map<string, string[]>();
  for (const r of rows) map.set(r.jobId, [...(map.get(r.jobId) ?? []), r.name]);
  return map;
}

/** Export payload for one booking change (attachment + plain-text body). */
export async function bookingExport(
  db: Db,
  workshop: typeof workshops.$inferSelect,
  jobId: string,
  change: BookingExport["change"]
): Promise<BookingExport | null> {
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.workshopId, workshop.id)));
  if (!job) return null;
  const names = (await serviceNamesFor(db, [job.id])).get(job.id) ?? [];
  const event = eventFor(job, workshop, names);
  const label = { created: "Neuer Termin", rescheduled: "Termin verschoben", cancelled: "Termin storniert" }[change];
  const when = new Intl.DateTimeFormat("de-DE", { timeZone: workshop.timezone, dateStyle: "full", timeStyle: "short" }).format(job.startsAt);
  return {
    change,
    workshop,
    jobId,
    ics: buildCalendar({ name: workshop.name, method: change === "cancelled" ? "CANCEL" : "REQUEST", events: [event] }),
    summary: `${label}: ${when} – ${event.summary}`,
    text: `${label}\n\n${when}\n${event.summary}\n\n${event.description}\n\nDer Kalendereintrag hängt als .ics an (gleiche UID bei Änderungen).`,
  };
}

/** Full feed: 30 days back, 120 days ahead, cancelled ones flagged. */
export async function feedCalendar(db: Db, workshop: typeof workshops.$inferSelect, now = new Date()): Promise<string> {
  const rows = await db
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.workshopId, workshop.id),
        gte(jobs.startsAt, new Date(now.getTime() - 30 * 86_400_000)),
        lte(jobs.startsAt, new Date(now.getTime() + 120 * 86_400_000))
      )
    )
    .orderBy(jobs.startsAt);
  const names = await serviceNamesFor(db, rows.map((r) => r.id));
  return buildCalendar({ name: `${workshop.name} – Werkstatttermine`, events: rows.map((r) => eventFor(r, workshop, names.get(r.id) ?? [])) });
}
