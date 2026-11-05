"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq, sql } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { workshops } from "@/lib/db/schema";
import { connectorSettingsSchema, parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import type { ActionResult } from "./jobs";

async function save(workshopId: string, value: unknown) {
  const { db } = await getStaffScope();
  await db
    .update(workshops)
    .set({ settings: sql`${workshops.settings} || jsonb_build_object('connectors', ${JSON.stringify(value)}::jsonb)` })
    .where(eq(workshops.id, workshopId));
}

export async function saveConnectorSettingsAction(value: unknown): Promise<ActionResult> {
  const parsed = connectorSettingsSchema.safeParse(value);
  if (!parsed.success) return { ok: false, message: "Bitte eine gültige E-Mail-Adresse angeben." };
  const { db, workshopId } = await getStaffScope();
  const [w] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const current = parseWorkshopSettings(w?.settings).connectors;
  // The feed id is only ever set by "Neuen Link erzeugen".
  await save(workshopId, {
    ...parsed.data,
    ical: { enabled: parsed.data.ical.enabled, feedId: current.ical.feedId ?? (parsed.data.ical.enabled ? randomUUID() : null) },
  });
  revalidatePath("/anbindung");
  return { ok: true, data: undefined };
}

/** New feed URL; every existing subscription stops working. */
export async function rotateIcalFeedAction(): Promise<ActionResult> {
  const { db, workshopId } = await getStaffScope();
  const [w] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const current = parseWorkshopSettings(w?.settings).connectors;
  await save(workshopId, { ...current, ical: { enabled: true, feedId: randomUUID() } });
  revalidatePath("/anbindung");
  return { ok: true, data: undefined };
}
