"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getStaffScope } from "@/lib/db/staff-client";
import { customers, deposits, jobs, services, workshops } from "@/lib/db/schema";
import { cancellationPolicySchema, depositSettingsSchema } from "@/lib/domain/workshop-settings";
import { links } from "@/lib/notifications/links";
import type { ActionResult } from "./jobs";

export type JobDepositInfo = {
  deposit: { status: string; amountCents: number; reason: string; payUrl: string | null; paidAt: string | null } | null;
  noShowCount: number;
};

export async function getJobDepositAction(jobId: string): Promise<ActionResult<JobDepositInfo>> {
  if (!z.uuid().safeParse(jobId).success) return { ok: false, message: "Ungültige Anfrage." };
  const { db, workshopId } = await getStaffScope();
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.workshopId, workshopId)));
  if (!job) return { ok: false, message: "Auftrag nicht gefunden." };
  const [d] = await db.select().from(deposits).where(eq(deposits.jobId, jobId));
  const [c] = job.customerId ? await db.select({ n: customers.noShowCount }).from(customers).where(eq(customers.id, job.customerId)) : [];
  return {
    ok: true,
    data: {
      deposit: d
        ? {
            status: d.status,
            amountCents: d.amountCents,
            reason: d.reason,
            payUrl: d.status === "pending" ? links.deposit(d.id, job.startsAt) : null,
            paidAt: d.paidAt?.toISOString() ?? null,
          }
        : null,
      noShowCount: c?.n ?? 0,
    },
  };
}

/** Past appointment, car never came: cancel as no-show (counter + deposit handled by DB trigger). */
export async function markNoShowAction(jobId: string, undo = false): Promise<ActionResult> {
  if (!z.uuid().safeParse(jobId).success) return { ok: false, message: "Ungültige Anfrage." };
  const { db, workshopId } = await getStaffScope();
  if (undo) {
    const updated = await db
      .update(jobs)
      .set({ noShowAt: null, status: "angenommen" })
      .where(and(eq(jobs.id, jobId), eq(jobs.workshopId, workshopId), isNotNull(jobs.noShowAt)))
      .returning({ id: jobs.id });
    if (!updated.length) return { ok: false, message: "Nicht als Nichterscheinen markiert." };
  } else {
    const updated = await db
      .update(jobs)
      .set({
        noShowAt: new Date(),
        status: "storniert",
        notes: sql`concat_ws(E'\n', ${jobs.notes}, ${"[Nicht erschienen] Vom Meister markiert."}::text)`,
      })
      .where(
        and(
          eq(jobs.id, jobId),
          eq(jobs.workshopId, workshopId),
          isNull(jobs.noShowAt),
          isNull(jobs.checkedInAt),
          sql`${jobs.startsAt} < now()`,
          sql`${jobs.status} in ('angenommen', 'wartet_auf_teile')`
        )
      )
      .returning({ id: jobs.id });
    if (!updated.length) return { ok: false, message: "Nur für vergangene Termine ohne Fahrzeugannahme möglich." };
  }
  revalidatePath("/kalender");
  revalidatePath("/auftraege");
  revalidatePath("/kunden");
  return { ok: true, data: undefined };
}

const settingsSchema = z.object({
  cancellationPolicy: cancellationPolicySchema,
  deposits: depositSettingsSchema,
});

export async function saveCancellationSettingsAction(value: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(value);
  if (!parsed.success) return { ok: false, message: "Bitte Eingaben prüfen." };
  const { db, workshopId } = await getStaffScope();
  await db
    .update(workshops)
    .set({
      settings: sql`${workshops.settings} || jsonb_build_object('cancellationPolicy', ${JSON.stringify(parsed.data.cancellationPolicy)}::jsonb, 'deposits', ${JSON.stringify(parsed.data.deposits)}::jsonb)`,
    })
    .where(eq(workshops.id, workshopId));
  revalidatePath("/einstellungen");
  return { ok: true, data: undefined };
}

export async function saveServiceDepositAction(serviceId: string, depositCents: number | null): Promise<ActionResult> {
  if (!z.uuid().safeParse(serviceId).success || (depositCents !== null && !(depositCents >= 0 && depositCents <= 100_000))) {
    return { ok: false, message: "Ungültiger Betrag." };
  }
  const { db, workshopId } = await getStaffScope();
  await db.update(services).set({ depositCents: depositCents || null }).where(and(eq(services.id, serviceId), eq(services.workshopId, workshopId)));
  revalidatePath("/einstellungen");
  return { ok: true, data: undefined };
}
