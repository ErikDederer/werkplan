"use server";

import { revalidatePath } from "next/cache";
import { getStaffScope } from "@/lib/db/staff-client";
import { generateDigest, weekStartOf } from "@/lib/analytics/digest";
import { getCurrentFeatures, getCurrentWorkshop } from "@/lib/repositories/workshops";
import { dispatchSoon } from "@/lib/notifications/dispatch-soon";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import type { ActionResult } from "./jobs";

/** "Bericht jetzt erstellen": digest of the last full week (same as Monday's run). */
export async function generateDigestNowAction(): Promise<ActionResult<{ status: string }>> {
  const { db, workshopId } = await getStaffScope();
  if (!(await getCurrentFeatures()).has("ai_digest")) return { ok: false, message: "Der KI-Wochenbericht ist im Tarif nicht enthalten." };
  const workshop = await getCurrentWorkshop();
  const week = weekStartOf(addDays(utcToZoned(new Date(), workshop.timezone).date, -7));
  try {
    const row = await generateDigest(db, workshopId, week);
    dispatchSoon(workshopId);
    revalidatePath("/analytik");
    if (row.status === "offline") return { ok: false, message: "KI ist nicht verbunden – Kennzahlen wurden gespeichert, Empfehlungen fehlen." };
    if (row.status === "failed") return { ok: false, message: "Die KI hat keine verwertbaren Empfehlungen geliefert. Bitte erneut versuchen." };
    return { ok: true, data: { status: row.status } };
  } catch (err) {
    console.error("[generateDigestNowAction]", err);
    return { ok: false, message: "Bericht konnte nicht erstellt werden." };
  }
}
