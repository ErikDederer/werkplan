import type { CampaignSettings } from "@/lib/domain/workshop-settings";

/** Pure campaign rules (season windows, service due), unit-tested. */

const DAY = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T12:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);
export const daysBetween = (fromIso: string, toIsoDate: string) =>
  Math.round((toDate(toIsoDate).getTime() - toDate(fromIso).getTime()) / DAY);
export const addDaysIso = (iso: string, days: number) => toIso(new Date(toDate(iso).getTime() + days * DAY));

export type SeasonWindow = { season: "spring" | "autumn"; start: string; end: string };

/** The tyre season window containing `today`, if any (end inclusive). */
export function activeTyreSeason(today: string, cfg: CampaignSettings["tyres"]): SeasonWindow | null {
  const year = Number(today.slice(0, 4));
  for (const season of ["spring", "autumn"] as const) {
    const start = `${year}-${season === "spring" ? cfg.springStart : cfg.autumnStart}`;
    const end = addDaysIso(start, cfg.windowDays - 1);
    if (today >= start && today <= end) return { season, start, end };
  }
  return null;
}

/** Next season start after `today` (for "next run" hints in the UI). */
export function nextTyreSeasonStart(today: string, cfg: CampaignSettings["tyres"]): SeasonWindow {
  const year = Number(today.slice(0, 4));
  const candidates = [year, year + 1].flatMap((y) =>
    (["spring", "autumn"] as const).map((season) => {
      const start = `${y}-${season === "spring" ? cfg.springStart : cfg.autumnStart}`;
      return { season, start, end: addDaysIso(start, cfg.windowDays - 1) };
    })
  );
  return candidates.find((c) => c.start > today)!;
}

/** Average annual mileage in Germany (KBA, rounded) when we can't estimate per vehicle. */
export const DEFAULT_KM_PER_YEAR = 13_000;

export type ServiceState = {
  lastServiceDate: string | null;
  lastServiceKm: number | null;
  /** Latest known odometer reading and when it was recorded. */
  mileageKm: number | null;
  mileageDate: string | null;
};

export type ServiceDue = { due: boolean; reason: "time" | "km" | null; estimatedKmSince: number | null };

/**
 * Due when the interval in months is reached (two weeks early is fine),
 * or the estimated kilometres since the last service reach the interval.
 * Vehicles without a known last service are never contacted.
 */
export function serviceDue(v: ServiceState, today: string, cfg: { intervalMonths: number; intervalKm: number }): ServiceDue {
  if (!v.lastServiceDate) return { due: false, reason: null, estimatedKmSince: null };

  let estimatedKmSince: number | null = null;
  if (v.lastServiceKm != null) {
    const reading = v.mileageKm != null && v.mileageKm >= v.lastServiceKm ? v.mileageKm : v.lastServiceKm;
    const readingDate = reading === v.mileageKm && v.mileageDate ? v.mileageDate : v.lastServiceDate;
    const recordedDays = Math.max(1, daysBetween(v.lastServiceDate, readingDate));
    const perDay =
      reading > v.lastServiceKm && recordedDays >= 30
        ? (reading - v.lastServiceKm) / recordedDays
        : DEFAULT_KM_PER_YEAR / 365;
    estimatedKmSince = Math.round(reading - v.lastServiceKm + perDay * Math.max(0, daysBetween(readingDate, today)));
  }

  const dueDate = new Date(toDate(v.lastServiceDate));
  dueDate.setUTCMonth(dueDate.getUTCMonth() + cfg.intervalMonths);
  if (today >= addDaysIso(toIso(dueDate), -14)) return { due: true, reason: "time", estimatedKmSince };
  if (estimatedKmSince != null && estimatedKmSince >= cfg.intervalKm) return { due: true, reason: "km", estimatedKmSince };
  return { due: false, reason: null, estimatedKmSince };
}
