"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { requireStaff } from "@/lib/auth/session";
import { savePhoneSettings } from "@/lib/repositories/phone";
import type { ActionResult } from "./jobs";

export async function savePhoneSettingsAction(value: unknown): Promise<ActionResult> {
  await requireStaff();
  try {
    await savePhoneSettings(value);
    revalidatePath("/telefon");
    return { ok: true, data: undefined };
  } catch (err) {
    if (err instanceof ZodError) return { ok: false, message: "Bitte Eingaben prüfen (Rufnummern im Format +49…)." };
    console.error("[savePhoneSettingsAction]", err);
    return { ok: false, message: "Speichern fehlgeschlagen." };
  }
}
