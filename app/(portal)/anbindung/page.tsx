import type { Metadata } from "next";
import { desc, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { connectorDeliveries, jobs, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { PLAN_LABELS } from "@/lib/domain/features";
import { links } from "@/lib/notifications/links";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";
import { ConnectorForm } from "@/components/anbindung/connector-form";
import { StatusBadge } from "@/components/status/status-badge";

export const metadata: Metadata = {
  title: "Kalender-Anbindung",
  description: "Buchungen per iCal-Abo, E-Mail mit Kalenderdatei oder DMS-Schnittstelle an das eigene Werkstattsystem übertragen.",
};

const CONNECTOR = { email: "E-Mail", pv_manager: "PV:Manager", wessels_mueller: "Wessels+Müller", ical: "iCal" } as const;
const CHANGE = { created: "neu", rescheduled: "verschoben", cancelled: "storniert", feed: "Abo" } as const;
const STATUS = {
  sent: { label: "übertragen", tone: "good" },
  skipped: { label: "übersprungen", tone: "neutral" },
  failed: { label: "Fehler", tone: "critical" },
  not_supported: { label: "nicht verfügbar", tone: "warning" },
} as const;

export default async function ConnectorPage() {
  const [{ db, workshopId }, workshop, features] = await Promise.all([getStaffScope(), getCurrentWorkshop(), getCurrentFeatures()]);
  const [w] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const settings = parseWorkshopSettings(w?.settings).connectors;
  const deliveries = await db
    .select({ d: connectorDeliveries, plate: jobs.licensePlate, startsAt: jobs.startsAt, label: jobs.serviceLabel })
    .from(connectorDeliveries)
    .leftJoin(jobs, eq(jobs.id, connectorDeliveries.jobId))
    .where(eq(connectorDeliveries.workshopId, workshopId))
    .orderBy(desc(connectorDeliveries.createdAt))
    .limit(25);
  const siteOnly = workshop.plan === "site_only";

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-heading text-2xl font-semibold">Kalender-Anbindung</h1>
        <p className="mt-1 text-sm text-muted-foreground">Tarif: {PLAN_LABELS[workshop.plan]}</p>
        {siteOnly && (
          <p className="mt-3 max-w-prose text-sm">
            Ihre Werkstatt nutzt „Nur Website“: Online-Buchung, KI-Assistent und Kundennachrichten laufen über WerkPlan im
            Hintergrund, Ihre Termine verwalten Sie weiter in Ihrem eigenen System. Jede Buchung kommt hier per Kalender-Abo
            und/oder E-Mail bei Ihnen an.
          </p>
        )}
      </header>

      {features.has("calendar_connector") ? (
        <ConnectorForm initial={settings} feedUrl={settings.ical.feedId ? links.icalFeed(settings.ical.feedId) : null} />
      ) : (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">Die Kalender-Anbindung ist in Ihrem Tarif nicht enthalten.</p>
      )}

      <section aria-labelledby="log-h" className="space-y-3">
        <h2 id="log-h" className="font-heading text-lg font-semibold">Letzte Übertragungen</h2>
        {deliveries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine Übertragungen.</p>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {deliveries.map(({ d, plate, startsAt, label }) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <span className="w-28 text-xs text-muted-foreground">{d.createdAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}</span>
                <span className="font-medium">{CONNECTOR[d.connector]}</span>
                <span className="text-muted-foreground">
                  {CHANGE[d.change]}
                  {plate ? ` · ${label} · ${plate}` : ""}
                  {startsAt ? ` · ${startsAt.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" })}` : ""}
                </span>
                <StatusBadge tone={STATUS[d.status].tone} label={STATUS[d.status].label} />
                {d.detail && <span className="basis-full text-xs text-muted-foreground">{d.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
