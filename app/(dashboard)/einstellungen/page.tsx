import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { services, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { isStripeConfigured } from "@/lib/payments";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import { CancellationSettingsForm } from "@/components/deposits/cancellation-settings-form";

export const metadata: Metadata = {
  title: "Storno & Anzahlung",
  description: "Stornobedingungen, Anzahlungen pro Leistung und Regeln für Kunden, die nicht erscheinen.",
};

export default async function SettingsPage() {
  const { db, workshopId } = await getStaffScope();
  const [[w], rows, features] = await Promise.all([
    db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId)),
    db
      .select({ id: services.id, name: services.nameDe, durationMinutes: services.durationMinutes, depositCents: services.depositCents })
      .from(services)
      .where(and(eq(services.workshopId, workshopId), eq(services.active, true)))
      .orderBy(asc(services.sortOrder)),
    getCurrentFeatures(),
  ]);
  const settings = parseWorkshopSettings(w?.settings);
  return (
    <div className="space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="font-heading text-2xl font-semibold">Storno &amp; Anzahlung</h1>
        <p className="mt-1 max-w-prose text-sm text-muted-foreground">
          Weniger Leerlauf durch Nichterscheinen: klare Stornobedingungen, Anzahlung für lange Arbeiten und für Kunden, die
          schon mehrfach nicht gekommen sind.
        </p>
      </header>
      {features.has("deposits") ? (
        <CancellationSettingsForm
          policy={settings.cancellationPolicy ?? { freeCancellationHours: 24, textDe: "", textEn: "" }}
          deposits={settings.deposits}
          services={rows}
          stripeConfigured={isStripeConfigured()}
        />
      ) : (
        <p className="rounded-lg border p-6 text-sm text-muted-foreground">Anzahlungen sind in Ihrem Tarif nicht enthalten.</p>
      )}
    </div>
  );
}
