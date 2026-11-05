import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { workshopFeatures, workshops } from "@/lib/db/schema";
import { resolveFeatures, type Feature } from "@/lib/domain/features";

/** Effective features of a workshop (plan defaults + overrides), for code paths without a staff session. */
export async function featuresOf(db: Db, workshop: { id: string; plan: typeof workshops.$inferSelect["plan"] }): Promise<Set<Feature>> {
  const overrides = await db
    .select({ feature: workshopFeatures.feature, enabled: workshopFeatures.enabled })
    .from(workshopFeatures)
    .where(eq(workshopFeatures.workshopId, workshop.id));
  return resolveFeatures(workshop.plan, overrides);
}

export async function loadWorkshopWithFeatures(db: Db, workshopId: string) {
  const [workshop] = await db.select().from(workshops).where(eq(workshops.id, workshopId));
  if (!workshop) return null;
  return { workshop, features: await featuresOf(db, workshop) };
}
