import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getStaffScope } from "@/lib/db/staff-client";
import { estimateCatalog, getEstimate } from "@/lib/estimates/service";
import { EstimateEditor } from "@/components/estimates/estimate-editor";

export const metadata: Metadata = {
  title: "Kostenvoranschlag",
  description: "Kostenvoranschlag bearbeiten und als PDF exportieren.",
};

export default async function EstimatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { db, workshopId } = await getStaffScope();
  const [estimate, catalog] = await Promise.all([getEstimate(db, workshopId, id), estimateCatalog(db, workshopId)]);
  if (!estimate) notFound();
  return (
    <EstimateEditor
      estimate={{
        id: estimate.id,
        number: estimate.number,
        status: estimate.status,
        customerName: estimate.customerName,
        vehicleLabel: estimate.vehicleLabel,
        licensePlate: estimate.licensePlate,
        problemDescription: estimate.problemDescription,
        items: estimate.items,
        notes: estimate.notes,
        vatRate: estimate.vatRate,
        validUntil: estimate.validUntil,
        createdByAi: estimate.createdByAi,
      }}
      catalog={catalog.map((s) => ({
        id: s.id, name: s.nameDe, priceCents: s.priceMaxCents ?? s.priceMinCents, durationMinutes: s.durationMinutes,
      }))}
    />
  );
}
