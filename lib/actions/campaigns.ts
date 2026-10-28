"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { getStaffScope } from "@/lib/db/staff-client";
import { campaignSettingsSchema } from "@/lib/domain/workshop-settings";
import { runCampaign } from "@/lib/notifications/campaigns";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import type { CampaignKind } from "@/lib/notifications/events";
import { saveCampaignSettings } from "@/lib/repositories/campaigns";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import type { ActionResult } from "./jobs";

const kindSchema = z.enum(["hu", "tyres", "service"]);

async function requireCampaigns() {
  await requireStaff();
  if (!(await getCurrentFeatures()).has("campaigns")) {
    throw new Error("Kampagnen sind in Ihrem Tarif nicht enthalten.");
  }
}

export async function saveCampaignSettingsAction(kind: CampaignKind, value: unknown): Promise<ActionResult> {
  try {
    await requireCampaigns();
    const k = kindSchema.parse(kind);
    const parsed = campaignSettingsSchema.shape[k].safeParse(value);
    if (!parsed.success) return { ok: false, message: "Bitte überprüfen Sie Ihre Angaben." };
    await saveCampaignSettings(k, parsed.data);
    revalidatePath("/kampagnen");
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Speichern fehlgeschlagen." };
  }
}

export async function runCampaignAction(kind: CampaignKind): Promise<ActionResult<{ enqueued: number }>> {
  try {
    await requireCampaigns();
    const { db, workshopId, staff } = await getStaffScope();
    const result = await runCampaign(db, { workshopId, kind: kindSchema.parse(kind), trigger: "manual", userId: staff.userId });
    if (!result.runId) return { ok: false, message: "Die Kampagne ist ausgeschaltet." };
    dispatchSoon(workshopId);
    revalidatePath("/kampagnen");
    revalidatePath("/nachrichten");
    return { ok: true, data: { enqueued: result.enqueued } };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Kampagne konnte nicht gestartet werden." };
  }
}
