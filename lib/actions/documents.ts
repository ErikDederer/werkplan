"use server";

import { z } from "zod";
import { getStaffScope } from "@/lib/db/staff-client";
import { confirmScan, scanRegistration, type ScanResponse } from "@/lib/documents/scan";
import { getCurrentFeatures } from "@/lib/repositories/workshops";
import { ApiError } from "@/lib/public-api/auth";
import { StorageUnavailableError } from "@/lib/storage/media";
import type { ActionResult } from "./jobs";

/** Photo of the Fahrzeugschein → fields to check in the vehicle form. */
export async function scanRegistrationAction(form: FormData): Promise<ActionResult<ScanResponse>> {
  try {
    const { db, workshopId } = await getStaffScope();
    if (!(await getCurrentFeatures()).has("document_scan")) {
      return { ok: false, message: "Der Dokumentenscan ist im Tarif nicht enthalten." };
    }
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Bitte ein Foto auswählen." };
    return { ok: true, data: await scanRegistration(db, workshopId, file, "werkplan") };
  } catch (err) {
    if (err instanceof ApiError || err instanceof StorageUnavailableError) return { ok: false, message: err.message };
    console.error("[scanRegistrationAction]", err);
    return { ok: false, message: "Scan fehlgeschlagen." };
  }
}

const fields = z.object({
  licensePlate: z.string().max(12).nullable().optional(),
  vin: z.string().max(17).nullable().optional(),
  hsn: z.string().max(4).nullable().optional(),
  tsn: z.string().max(3).nullable().optional(),
  make: z.string().max(60).nullable().optional(),
  model: z.string().max(60).nullable().optional(),
  firstRegistration: z.string().max(10).nullable().optional(),
  nextHuDate: z.string().max(10).nullable().optional(),
});

/** After the vehicle was saved with the (checked) data. */
export async function confirmScanAction(scanId: string, vehicleId: string, confirmed: z.input<typeof fields>): Promise<ActionResult> {
  const parsed = fields.safeParse(confirmed);
  if (!z.uuid().safeParse(scanId).success || !z.uuid().safeParse(vehicleId).success || !parsed.success) {
    return { ok: false, message: "Ungültige Anfrage." };
  }
  const { db, workshopId, staff } = await getStaffScope();
  await confirmScan(db, workshopId, scanId, { confirmed: parsed.data, vehicleId, userId: staff.userId });
  return { ok: true, data: undefined };
}
