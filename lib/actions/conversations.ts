"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/actions/jobs";
import {
  getConversationForJob,
  resolveHandoff,
  type ConversationView,
} from "@/lib/repositories/conversations";

const uuid = z.uuid();

/** Loaded on demand when staff open the AI section of a job. */
export async function getJobConversationAction(
  jobId: string
): Promise<ActionResult<ConversationView | null>> {
  await requireStaff();
  if (!uuid.safeParse(jobId).success) return { ok: false, message: "Ungültige Anfrage." };
  try {
    return { ok: true, data: await getConversationForJob(jobId) };
  } catch (err) {
    console.error("[getJobConversationAction]", err);
    return { ok: false, message: "Gespräch konnte nicht geladen werden." };
  }
}

export async function resolveHandoffAction(id: string): Promise<ActionResult> {
  await requireStaff();
  if (!uuid.safeParse(id).success) return { ok: false, message: "Ungültige Anfrage." };
  try {
    await resolveHandoff(id);
    revalidatePath("/anfragen");
    return { ok: true, data: undefined };
  } catch (err) {
    console.error("[resolveHandoffAction]", err);
    return { ok: false, message: "Konnte nicht als erledigt markiert werden." };
  }
}
