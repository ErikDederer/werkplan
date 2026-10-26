const euro = new Intl.NumberFormat("de-DE", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

/** 8900 → "89 €". Whole euros only — catalog prices are estimates. */
export function formatEuro(cents: number): string {
  return euro.format(Math.round(cents / 100));
}

/**
 * Catalog price range as customers see it:
 * 0/0 → "kostenlos", 2900/2900 → "29 €", 8900/13900 → "89–139 €",
 * 2900/null → "ab 29 €".
 */
export function formatPriceRange(minCents: number, maxCents: number | null): string {
  if (minCents === 0 && (maxCents === null || maxCents === 0)) return "kostenlos";
  if (maxCents === null) return `ab ${formatEuro(minCents)}`;
  if (maxCents === minCents) return formatEuro(minCents);
  return `${Math.round(minCents / 100)}–${formatEuro(maxCents)}`;
}

/** 135 → "2 Std. 15 Min.", 45 → "45 Min.", 120 → "2 Std." */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} Min.`;
  if (m === 0) return `${h} Std.`;
  return `${h} Std. ${m} Min.`;
}

/** Days from `todayISO` until `dateISO` (negative = past). */
export function daysUntil(dateISO: string, todayISO: string): number {
  const [y1, m1, d1] = todayISO.split("-").map(Number);
  const [y2, m2, d2] = dateISO.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** "2026-11-14" → "14.11.2026". */
export function formatDateDE(dateISO: string): string {
  const [y, m, d] = dateISO.split("-");
  return `${d}.${m}.${y}`;
}
