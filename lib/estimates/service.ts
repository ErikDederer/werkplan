import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { costEstimates, customers, jobs, services, vehicles, type EstimateItem } from "@/lib/db/schema";
import { draftEstimate } from "@/lib/ai/estimate";
import { ApiError } from "@/lib/public-api/auth";

export type Estimate = typeof costEstimates.$inferSelect;

export async function listEstimates(db: Db, workshopId: string): Promise<Estimate[]> {
  return db.select().from(costEstimates).where(eq(costEstimates.workshopId, workshopId)).orderBy(desc(costEstimates.createdAt)).limit(200);
}

export async function getEstimate(db: Db, workshopId: string, id: string): Promise<Estimate | null> {
  const [row] = await db
    .select()
    .from(costEstimates)
    .where(and(eq(costEstimates.id, id), eq(costEstimates.workshopId, workshopId)));
  return row ?? null;
}

async function catalog(db: Db, workshopId: string) {
  return db
    .select({
      id: services.id, nameDe: services.nameDe, category: services.category,
      durationMinutes: services.durationMinutes, priceMinCents: services.priceMinCents, priceMaxCents: services.priceMaxCents,
    })
    .from(services)
    .where(and(eq(services.workshopId, workshopId), eq(services.active, true)))
    .orderBy(asc(services.sortOrder));
}

/**
 * New estimate for a vehicle (or a job). With `useAi` the positions are
 * drafted from the problem description; without model access the draft
 * starts empty and says so.
 */
export async function createEstimate(
  db: Db,
  workshopId: string,
  input: { vehicleId?: string | null; jobId?: string | null; problem: string; useAi: boolean; userId: string | null },
  now = new Date()
): Promise<{ id: string; aiUsed: boolean }> {
  let vehicle: typeof vehicles.$inferSelect | undefined;
  let customer: typeof customers.$inferSelect | undefined;
  let job: typeof jobs.$inferSelect | undefined;
  if (input.jobId) {
    [job] = await db.select().from(jobs).where(and(eq(jobs.id, input.jobId), eq(jobs.workshopId, workshopId)));
    if (!job) throw new ApiError(404, "not_found", "Auftrag nicht gefunden.");
  }
  const vehicleId = input.vehicleId ?? job?.vehicleId ?? null;
  if (vehicleId) {
    [vehicle] = await db.select().from(vehicles).where(and(eq(vehicles.id, vehicleId), eq(vehicles.workshopId, workshopId)));
    if (!vehicle) throw new ApiError(404, "not_found", "Fahrzeug nicht gefunden.");
  }
  const customerId = vehicle?.customerId ?? job?.customerId ?? null;
  if (customerId) [customer] = await db.select().from(customers).where(eq(customers.id, customerId));

  let items: EstimateItem[] = [];
  let notes: string | null = null;
  let aiUsed = false;
  if (input.useAi && input.problem.trim()) {
    const draft = await draftEstimate(db, {
      workshopId,
      problem: input.problem,
      vehicle: vehicle
        ? { make: vehicle.make, model: vehicle.model, year: vehicle.modelYear, mileageKm: vehicle.mileageKm }
        : job ? { make: job.vehicleMake, model: job.vehicleModel, year: null, mileageKm: job.mileageKm } : null,
      catalog: await catalog(db, workshopId),
    });
    if (draft) {
      items = draft.items;
      notes = draft.notes || null;
      aiUsed = true;
    }
  }

  const validUntil = new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  // Unique (workshop, number): retry once if two drafts race for the same number.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [{ number }] = (await db.execute<{ number: string }>(
      sql`select private.next_estimate_number(${workshopId}) as number`
    )) as unknown as { number: string }[];
    try {
      const [row] = await db
        .insert(costEstimates)
        .values({
          workshopId,
          number,
          jobId: job?.id ?? null,
          customerId,
          vehicleId,
          customerName: customer?.name ?? job?.customerName ?? null,
          vehicleLabel: vehicle ? `${vehicle.make} ${vehicle.model}` : job ? `${job.vehicleMake} ${job.vehicleModel}` : null,
          licensePlate: vehicle?.licensePlate ?? job?.licensePlate ?? null,
          problemDescription: input.problem.trim() || null,
          items,
          notes,
          validUntil,
          createdByAi: aiUsed,
          createdBy: input.userId,
        })
        .returning({ id: costEstimates.id });
      return { id: row.id, aiUsed };
    } catch (err) {
      if ((err as { cause?: { code?: string } }).cause?.code !== "23505" || attempt === 2) throw err;
    }
  }
  throw new Error("unreachable");
}

export async function updateEstimate(
  db: Db,
  workshopId: string,
  id: string,
  patch: { items?: EstimateItem[]; notes?: string | null; problemDescription?: string | null; validUntil?: string | null; status?: "draft" | "final" }
) {
  const existing = await getEstimate(db, workshopId, id);
  if (!existing) throw new ApiError(404, "not_found", "Kostenvoranschlag nicht gefunden.");
  await db.update(costEstimates).set(patch).where(eq(costEstimates.id, id));
}

export async function deleteEstimate(db: Db, workshopId: string, id: string) {
  await db.delete(costEstimates).where(and(eq(costEstimates.id, id), eq(costEstimates.workshopId, workshopId)));
}

export async function estimateCatalog(db: Db, workshopId: string) {
  return catalog(db, workshopId);
}
