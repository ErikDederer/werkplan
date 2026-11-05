import type { EstimateItem } from "@/lib/db/schema";

/** Gross prices (catalog prices include VAT); net and VAT are derived. Pure, unit-tested. */
export function estimateTotals(items: EstimateItem[], vatRate: number) {
  const gross = items.reduce((sum, i) => sum + Math.round(i.quantity * i.unitPriceCents), 0);
  const net = Math.round(gross / (1 + vatRate / 100));
  const minutes = items.reduce((sum, i) => sum + (i.durationMinutes ?? 0) * i.quantity, 0);
  return { grossCents: gross, netCents: net, vatCents: gross - net, durationMinutes: minutes };
}

export const formatEuro = (cents: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
