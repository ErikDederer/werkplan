import "server-only";
import { and, asc, eq, gte } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { services, workshopClosures, workshopHours, workshops } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { utcToZoned } from "@/lib/scheduling/time";

export type PublicService = {
  id: string;
  slug: string;
  nameDe: string;
  nameEn: string;
  descriptionDe: string | null;
  descriptionEn: string | null;
  category: string;
  durationMinutes: number;
  priceMinCents: number;
  priceMaxCents: number | null;
  /** Deposit due at online booking (null = none). */
  depositCents: number | null;
};

export type PublicWorkshopInfo = {
  name: string;
  legalName: string | null;
  phone: string | null;
  email: string | null;
  address: { street: string | null; postalCode: string | null; city: string | null };
  timezone: string;
  openingHours: { weekday: number; windows: { start: string; end: string }[] }[];
  upcomingClosures: { startsOn: string; endsOn: string; reason: string | null }[];
  services: PublicService[];
  faq: { topic: string; questionDe: string; answerDe: string; questionEn: string; answerEn: string }[];
  cancellationPolicy: { freeCancellationHours: number; textDe: string; textEn: string } | null;
  booking: {
    mode: "instant" | "request";
    minLeadMinutes: number;
    horizonDays: number;
    slotStepMinutes: number;
  };
};

/**
 * Everything a customer may know about the workshop — no staff, internal
 * notes or resource details. Shared by the website and (phase 2) the AI
 * assistant's get_workshop_info tool, so both answer from the same data.
 */
export async function getPublicWorkshopInfo(
  db: Db,
  workshop: typeof workshops.$inferSelect
): Promise<PublicWorkshopInfo> {
  const today = utcToZoned(new Date(), workshop.timezone).date;
  const [hours, closures, serviceRows] = await Promise.all([
    db.select().from(workshopHours).where(eq(workshopHours.workshopId, workshop.id)),
    db
      .select()
      .from(workshopClosures)
      .where(and(eq(workshopClosures.workshopId, workshop.id), gte(workshopClosures.endsOn, today)))
      .orderBy(asc(workshopClosures.startsOn))
      .limit(10),
    db
      .select()
      .from(services)
      .where(
        and(
          eq(services.workshopId, workshop.id),
          eq(services.active, true),
          eq(services.onlineBookable, true)
        )
      )
      .orderBy(asc(services.sortOrder), asc(services.nameDe)),
  ]);
  const settings = parseWorkshopSettings(workshop.settings);

  return {
    name: workshop.name,
    legalName: workshop.legalName,
    phone: workshop.phone,
    email: workshop.email,
    address: { street: workshop.street, postalCode: workshop.postalCode, city: workshop.city },
    timezone: workshop.timezone,
    openingHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
      weekday,
      windows: hours
        .filter((h) => h.weekday === weekday)
        .map((h) => ({ start: h.openTime.slice(0, 5), end: h.closeTime.slice(0, 5) }))
        .sort((a, b) => a.start.localeCompare(b.start)),
    })),
    upcomingClosures: closures.map((c) => ({ startsOn: c.startsOn, endsOn: c.endsOn, reason: c.reason })),
    services: serviceRows.map((s) => ({
      id: s.id,
      slug: s.slug,
      nameDe: s.nameDe,
      nameEn: s.nameEn,
      descriptionDe: s.descriptionDe,
      descriptionEn: s.descriptionEn,
      category: s.category,
      durationMinutes: s.durationMinutes,
      priceMinCents: s.priceMinCents,
      priceMaxCents: s.priceMaxCents,
      depositCents: s.depositCents ?? null,
    })),
    faq: settings.faq,
    cancellationPolicy: settings.cancellationPolicy ?? null,
    booking: {
      mode: workshop.bookingMode,
      minLeadMinutes: workshop.minLeadMinutes,
      horizonDays: workshop.bookingHorizonDays,
      slotStepMinutes: workshop.slotStepMinutes,
    },
  };
}
