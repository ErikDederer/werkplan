"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getStaffScope } from "@/lib/db/staff-client";
import { inspectionFindings, services } from "@/lib/db/schema";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import {
  listFindings,
  listVoiceNotes,
  regenerateFindingText,
  sendApprovalRequest,
  updateFinding,
  type FindingView,
  type VoiceNoteView,
} from "@/lib/inspection/service";
import { links } from "@/lib/notifications/links";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import { ApiError } from "@/lib/public-api/auth";
import type { ActionResult } from "./jobs";

export type JobInspection = {
  enabled: boolean;
  aiEnabled: boolean;
  findings: FindingView[];
  voiceNotes: VoiceNoteView[];
  catalog: { id: string; name: string; priceMinCents: number; priceMaxCents: number | null }[];
  /** Customer page for findings already sent (preview for the Meister). */
  approvalUrl: string | null;
};

const uuid = z.uuid();

function fail(err: unknown, fallback: string): { ok: false; message: string } {
  if (err instanceof ApiError) return { ok: false, message: err.message };
  console.error("[inspection]", err);
  return { ok: false, message: fallback };
}

export async function getJobInspectionAction(jobId: string): Promise<ActionResult<JobInspection>> {
  if (!uuid.safeParse(jobId).success) return { ok: false, message: "Ungültige Anfrage." };
  try {
    const { db, workshopId } = await getStaffScope();
    const features = await getCurrentFeatures();
    if (!features.has("digital_inspection")) {
      return { ok: true, data: { enabled: false, aiEnabled: false, findings: [], voiceNotes: [], catalog: [], approvalUrl: null } };
    }
    const [findings, voiceNotes, catalog] = await Promise.all([
      listFindings(db, workshopId, jobId),
      listVoiceNotes(db, workshopId, jobId),
      db
        .select({ id: services.id, name: services.nameDe, priceMinCents: services.priceMinCents, priceMaxCents: services.priceMaxCents })
        .from(services)
        .where(and(eq(services.workshopId, workshopId), eq(services.active, true)))
        .orderBy(asc(services.sortOrder)),
    ]);
    const anySent = findings.some((f) => f.sentAt);
    return {
      ok: true,
      data: {
        enabled: true,
        aiEnabled: features.has("ai_inspection_text"),
        findings,
        voiceNotes,
        catalog,
        approvalUrl: anySent ? links.approval(jobId) : null,
      },
    };
  } catch (err) {
    return fail(err, "Befunde konnten nicht geladen werden.");
  }
}

const patchSchema = z.object({
  urgency: z.enum(["red", "yellow", "green"]).optional(),
  titleDe: z.string().trim().max(200).nullable().optional(),
  customerText: z.string().trim().max(2000).nullable().optional(),
  customerTextDe: z.string().trim().max(2000).nullable().optional(),
  serviceId: z.uuid().nullable().optional(),
  priceMinCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  priceMaxCents: z.number().int().min(0).max(10_000_000).nullable().optional(),
  withdrawn: z.boolean().optional(),
});

export async function updateFindingAction(id: string, patch: z.input<typeof patchSchema>): Promise<ActionResult> {
  const parsed = patchSchema.safeParse(patch);
  if (!uuid.safeParse(id).success || !parsed.success) return { ok: false, message: "Bitte Eingaben prüfen." };
  if (
    parsed.data.priceMinCents != null && parsed.data.priceMaxCents != null &&
    parsed.data.priceMaxCents < parsed.data.priceMinCents
  ) return { ok: false, message: "Der Höchstpreis ist kleiner als der Mindestpreis." };
  try {
    const { db, workshopId } = await getStaffScope();
    await updateFinding(db, workshopId, id, parsed.data);
    return { ok: true, data: undefined };
  } catch (err) {
    return fail(err, "Befund konnte nicht gespeichert werden.");
  }
}

export async function regenerateFindingTextAction(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return { ok: false, message: "Ungültige Anfrage." };
  try {
    const { db, workshopId } = await getStaffScope();
    if (!(await getCurrentFeatures()).has("ai_inspection_text")) {
      return { ok: false, message: "KI-Texte sind im Tarif nicht enthalten." };
    }
    await regenerateFindingText(db, workshopId, id);
    const [f] = await db.select({ ai: inspectionFindings.aiStatus }).from(inspectionFindings).where(eq(inspectionFindings.id, id));
    if (f?.ai === "offline") return { ok: false, message: "KI ist nicht verbunden – bitte Text selbst eintragen." };
    return { ok: true, data: undefined };
  } catch (err) {
    return fail(err, "Text konnte nicht erzeugt werden.");
  }
}

export async function sendApprovalAction(jobId: string, findingIds: string[]): Promise<ActionResult<{ sent: number }>> {
  if (!uuid.safeParse(jobId).success || !z.array(z.uuid()).max(30).safeParse(findingIds).success) {
    return { ok: false, message: "Ungültige Anfrage." };
  }
  try {
    const { db, workshopId, staff } = await getStaffScope();
    const owned = await db
      .select({ id: inspectionFindings.id })
      .from(inspectionFindings)
      .where(and(eq(inspectionFindings.workshopId, workshopId), inArray(inspectionFindings.id, findingIds)));
    const result = await sendApprovalRequest(db, workshopId, staff.userId, jobId, owned.map((o) => o.id));
    dispatchSoon(workshopId);
    revalidatePath("/nachrichten");
    return { ok: true, data: result };
  } catch (err) {
    return fail(err, "Freigabe konnte nicht verschickt werden.");
  }
}
