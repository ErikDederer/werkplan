import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { Bot, FileText } from "lucide-react";
import { getStaffScope } from "@/lib/db/staff-client";
import { customers, vehicles } from "@/lib/db/schema";
import { listEstimates } from "@/lib/estimates/service";
import { estimateTotals, formatEuro } from "@/lib/estimates/totals";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import { NewEstimateForm } from "@/components/estimates/new-estimate-form";
import { StatusBadge } from "@/components/status/status-badge";

export const metadata: Metadata = {
  title: "Kostenvoranschläge",
  description: "Kostenvoranschläge mit KI-Entwurf aus Problembeschreibung und Leistungskatalog, Export als PDF.",
};

export default async function EstimatesPage() {
  const { db, workshopId } = await getStaffScope();
  const [estimates, vehicleRows, features] = await Promise.all([
    listEstimates(db, workshopId),
    db
      .select({ id: vehicles.id, plate: vehicles.licensePlate, make: vehicles.make, model: vehicles.model, customer: customers.name })
      .from(vehicles)
      .leftJoin(customers, eq(customers.id, vehicles.customerId))
      .where(eq(vehicles.workshopId, workshopId))
      .orderBy(asc(customers.name)),
    getCurrentFeatures(),
  ]);

  return (
    <div className="space-y-8 p-4 sm:p-6">
      <header>
        <h1 className="font-heading text-2xl font-semibold">Kostenvoranschläge</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {features.has("ai_estimates")
            ? "Problem beschreiben – die KI stellt passende Positionen aus Ihrem Leistungskatalog zusammen. Preise und Zeiten kommen immer aus dem Katalog; Sie prüfen und passen an."
            : "Positionen aus dem Leistungskatalog zusammenstellen und als PDF exportieren."}
        </p>
      </header>

      <NewEstimateForm
        aiEnabled={features.has("ai_estimates")}
        vehicles={vehicleRows.map((v) => ({ id: v.id, label: `${v.customer ?? "ohne Kunde"} · ${v.make} ${v.model} · ${v.plate ?? "–"}` }))}
      />

      <section aria-labelledby="estimates-list">
        <h2 id="estimates-list" className="mb-3 font-heading text-lg font-semibold">Alle Kostenvoranschläge</h2>
        {estimates.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine Kostenvoranschläge.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {estimates.map((e) => (
              <li key={e.id}>
                <Link href={`/kostenvoranschlaege/${e.id}`} className="flex items-center gap-3 p-4 hover:bg-muted/40 focus-visible:bg-muted/40">
                  <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {e.number}
                      <StatusBadge tone={e.status === "final" ? "good" : "warning"} label={e.status === "final" ? "Fertig" : "Entwurf"} />
                      {e.createdByAi && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Bot className="size-3.5" aria-hidden /> KI-Entwurf
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {[e.customerName, e.vehicleLabel, e.licensePlate].filter(Boolean).join(" · ") || "ohne Fahrzeug"}
                    </span>
                  </span>
                  <span className="text-sm font-medium tabular-nums">{formatEuro(estimateTotals(e.items, e.vatRate).grossCents)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
