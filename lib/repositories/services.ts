import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { services } from "@/lib/db/schema";
import type { Service, ServiceCategory } from "./types";

export function toService(row: typeof services.$inferSelect): Service {
  return {
    id: row.id,
    slug: row.slug,
    nameDe: row.nameDe,
    nameEn: row.nameEn,
    descriptionDe: row.descriptionDe,
    descriptionEn: row.descriptionEn,
    category: row.category as ServiceCategory,
    durationMinutes: row.durationMinutes,
    bufferMinutes: row.bufferMinutes,
    priceMinCents: row.priceMinCents,
    priceMaxCents: row.priceMaxCents,
    requiredBayType: row.requiredBayType,
    requiredSkill: row.requiredSkill,
    onlineBookable: row.onlineBookable,
    active: row.active,
    sortOrder: row.sortOrder,
  };
}

export async function listServices(
  options: { includeInactive?: boolean } = {}
): Promise<Service[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(services)
    .where(
      options.includeInactive
        ? eq(services.workshopId, workshopId)
        : and(eq(services.workshopId, workshopId), eq(services.active, true))
    )
    .orderBy(asc(services.sortOrder), asc(services.nameDe));
  return rows.map(toService);
}

/** slug → German label, for rows that only carry service_type (jobs, requests). */
export async function getServiceLabels(): Promise<Record<string, string>> {
  const all = await listServices({ includeInactive: true });
  return Object.fromEntries(all.map((s) => [s.slug, s.nameDe]));
}
