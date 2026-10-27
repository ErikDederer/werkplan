import "server-only";
import { cache } from "react";
import { eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { workshopHours, workshops, workshopFeatures } from "@/lib/db/schema";
import { slotGrid } from "@/lib/scheduling/grid";
import { resolveFeatures, type Feature } from "@/lib/domain/features";
import type { Workshop } from "./types";

export function toWorkshop(row: typeof workshops.$inferSelect): Workshop {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    timezone: row.timezone,
    phone: row.phone,
    email: row.email,
    street: row.street,
    postalCode: row.postalCode,
    city: row.city,
    plan: row.plan,
    bookingMode: row.bookingMode,
    slotStepMinutes: row.slotStepMinutes,
    minLeadMinutes: row.minLeadMinutes,
    bookingHorizonDays: row.bookingHorizonDays,
  };
}

/** The signed-in member's workshop, memoized per request. */
export const getCurrentWorkshop = cache(async (): Promise<Workshop> => {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db.select().from(workshops).where(eq(workshops.id, workshopId));
  if (!row) throw new Error("Werkstatt nicht gefunden.");
  return toWorkshop(row);
});

/** Effective feature set: plan defaults plus per-workshop overrides. */
export const getCurrentFeatures = cache(async (): Promise<Set<Feature>> => {
  const { db, workshopId } = await getStaffScope();
  const workshop = await getCurrentWorkshop();
  const overrides = await db
    .select({ feature: workshopFeatures.feature, enabled: workshopFeatures.enabled })
    .from(workshopFeatures)
    .where(eq(workshopFeatures.workshopId, workshopId));
  return resolveFeatures(workshop.plan, overrides);
});

/** Calendar row labels derived from the workshop's opening hours. */
export async function getCalendarSlots(): Promise<string[]> {
  const { db, workshopId } = await getStaffScope();
  const workshop = await getCurrentWorkshop();
  const hours = await db
    .select()
    .from(workshopHours)
    .where(eq(workshopHours.workshopId, workshopId));
  const grid = slotGrid(
    hours.map((h) => ({ weekday: h.weekday, start: h.openTime, end: h.closeTime })),
    workshop.slotStepMinutes
  );
  return grid.length ? grid : slotGrid([{ weekday: 1, start: "08:00", end: "17:00" }], 30);
}
