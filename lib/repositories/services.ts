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

export type ServiceInput = Omit<Service, "id" | "slug" | "sortOrder">;

export async function createService(input: ServiceInput, slug: string): Promise<Service> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .insert(services)
    .values({ ...input, workshopId, slug, sortOrder: 1000 })
    .returning();
  return toService(row);
}

export async function updateService(id: string, input: ServiceInput): Promise<Service> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .update(services)
    .set(input)
    .where(and(eq(services.id, id), eq(services.workshopId, workshopId)))
    .returning();
  if (!row) throw new Error("Leistung nicht gefunden.");
  return toService(row);
}
