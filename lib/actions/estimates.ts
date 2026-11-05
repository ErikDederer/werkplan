"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { jobs } from "@/lib/db/schema";
import { getStaffScope } from "@/lib/db/staff-client";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import { createEstimate, deleteEstimate, updateEstimate } from "@/lib/estimates/service";
import { ApiError } from "@/lib/public-api/auth";
import type { ActionResult } from "./jobs";

const createSchema = z.object({
  vehicleId: z.uuid().nullable(),
  jobId: z.uuid().nullable(),
  problem: z.string().trim().max(3000),
  useAi: z.boolean(),
});

export async function createEstimateAction(values: z.input<typeof createSchema>): Promise<ActionResult<{ id: string; aiUsed: boolean }>> {
  const parsed = createSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: "Bitte Eingaben prüfen." };
  try {
    const { db, workshopId, staff } = await getStaffScope();
    const features = await getCurrentFeatures();
    const result = await createEstimate(db, workshopId, {
      ...parsed.data,
      useAi: parsed.data.useAi && features.has("ai_estimates"),
      userId: staff.userId,
    });
    revalidatePath("/kostenvoranschlaege");
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, message: err.message };
    console.error("[createEstimateAction]", err);
    return { ok: false, message: "Kostenvoranschlag konnte nicht angelegt werden." };
  }
}

/** From the job drawer: problem = job notes, then open the editor. */
export async function createEstimateForJobAction(jobId: string) {
  if (!z.uuid().safeParse(jobId).success) return;
  const { db, workshopId, staff } = await getStaffScope();
  const features = await getCurrentFeatures();
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.workshopId, workshopId)));
  if (!job) return;
  const { id } = await createEstimate(db, workshopId, {
    jobId,
    problem: [job.serviceLabel, job.notes].filter(Boolean).join("\n"),
    useAi: features.has("ai_estimates"),
    userId: staff.userId,
  });
  redirect(`/kostenvoranschlaege/${id}`);
}

const itemSchema = z.object({
  kind: z.enum(["service", "part", "labor"]),
  serviceId: z.uuid().nullable().optional(),
  description: z.string().trim().min(1).max(200),
  quantity: z.number().min(0.1).max(100),
  unitPriceCents: z.number().int().min(0).max(10_000_000),
  durationMinutes: z.number().int().min(0).max(6000).nullable().optional(),
});

const saveSchema = z.object({
  items: z.array(itemSchema).max(40),
  notes: z.string().trim().max(2000).nullable(),
  problemDescription: z.string().trim().max(3000).nullable(),
  validUntil: z.iso.date().nullable(),
  status: z.enum(["draft", "final"]),
});

export async function saveEstimateAction(id: string, values: z.input<typeof saveSchema>): Promise<ActionResult> {
  const parsed = saveSchema.safeParse(values);
  if (!z.uuid().safeParse(id).success || !parsed.success) {
    return { ok: false, message: "Bitte alle Positionen prüfen (Beschreibung, Menge, Preis)." };
  }
  try {
    const { db, workshopId } = await getStaffScope();
    await updateEstimate(db, workshopId, id, parsed.data);
    revalidatePath("/kostenvoranschlaege");
    return { ok: true, data: undefined };
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, message: err.message };
    console.error("[saveEstimateAction]", err);
    return { ok: false, message: "Speichern fehlgeschlagen." };
  }
}

export async function deleteEstimateAction(id: string) {
  if (!z.uuid().safeParse(id).success) return;
  const { db, workshopId } = await getStaffScope();
  await deleteEstimate(db, workshopId, id);
  revalidatePath("/kostenvoranschlaege");
  redirect("/kostenvoranschlaege");
}
