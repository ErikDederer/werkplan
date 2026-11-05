import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, lt } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { documentScans, workshops, type RegistrationFields } from "@/lib/db/schema";
import { parseWorkshopSettings } from "@/lib/domain/workshop-settings";
import { extractRegistration } from "@/lib/ai/document-scan";
import { ApiError } from "@/lib/public-api/auth";
import { extensionFor, IMAGE_TYPES, isStorageConfigured, putFile, removeFiles, StorageUnavailableError } from "@/lib/storage/media";

/**
 * Registration document scans (phase 5). Upload → private Storage →
 * Claude vision → fields for the person to confirm. Nothing reaches a
 * vehicle without that confirmation. Unconfirmed images go after 24 h,
 * confirmed ones after the workshop's retention period.
 */

const BUCKET = "documents";
const MAX_BYTES = 10 * 1024 * 1024;
const UNCONFIRMED_HOURS = 24;

export type ScanResponse = {
  scanId: string;
  status: "extracted" | "failed" | "offline";
  fields: RegistrationFields;
  message: string | null;
};

const MESSAGES = {
  offline: "Automatisches Auslesen ist gerade nicht verfügbar – bitte die Daten von Hand eintragen.",
  not_a_registration: "Auf dem Foto ist kein Fahrzeugschein zu erkennen. Bitte Teil I der Zulassungsbescheinigung fotografieren.",
  unreadable: "Das Foto ist nicht gut lesbar. Bitte bei gutem Licht und ohne Spiegelung erneut fotografieren oder von Hand eintragen.",
};

export async function scanRegistration(
  db: Db,
  workshopId: string,
  file: File,
  source: "website" | "werkplan" | "mobile"
): Promise<ScanResponse> {
  if (!isStorageConfigured()) throw new StorageUnavailableError();
  if (!IMAGE_TYPES.includes(file.type)) throw new ApiError(415, "unsupported_type", "Bitte ein Foto (JPEG, PNG, WebP oder HEIC) hochladen.");
  if (file.size > MAX_BYTES) throw new ApiError(413, "too_large", "Das Foto ist zu groß (max. 10 MB).");

  const id = randomUUID();
  const path = `${workshopId}/scans/${id}.${extensionFor(file.type)}`;
  const bytes = new Uint8Array(await file.arrayBuffer());
  await putFile(BUCKET, path, bytes, file.type);

  let result;
  try {
    result = await extractRegistration(db, workshopId, { bytes, type: file.type });
  } catch (err) {
    console.error("[scan] extraction failed", err);
    result = { ok: false as const, reason: "unreadable" as const };
  }
  const status = result.ok ? "extracted" : result.reason === "offline" ? "offline" : "failed";
  const fields = result.ok ? result.fields : {};
  await db.insert(documentScans).values({
    id,
    workshopId,
    source,
    storagePath: path,
    contentType: file.type,
    status,
    extracted: fields,
    deleteAfter: new Date(Date.now() + UNCONFIRMED_HOURS * 3_600_000),
  });
  return { scanId: id, status, fields, message: result.ok ? null : MESSAGES[result.reason] };
}

/** The person saved the (possibly corrected) data: link the scan and start the retention clock. */
export async function confirmScan(
  db: Db,
  workshopId: string,
  scanId: string,
  input: { confirmed: RegistrationFields; vehicleId?: string | null; customerId?: string | null; userId?: string | null }
): Promise<boolean> {
  const [ws] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  const days = parseWorkshopSettings(ws?.settings).documents.retentionDays;
  const updated = await db
    .update(documentScans)
    .set({
      status: "confirmed",
      confirmed: input.confirmed,
      confirmedAt: new Date(),
      confirmedBy: input.userId ?? null,
      vehicleId: input.vehicleId ?? null,
      customerId: input.customerId ?? null,
      deleteAfter: new Date(Date.now() + days * 86_400_000),
    })
    .where(and(eq(documentScans.id, scanId), eq(documentScans.workshopId, workshopId)))
    .returning({ id: documentScans.id });
  return updated.length > 0;
}

/** Daily: delete expired images (Storage API) and keep only the extracted data. */
export async function runDocumentRetention(db: Db, now = new Date()): Promise<{ deleted: number }> {
  const due = await db
    .select({ id: documentScans.id, path: documentScans.storagePath, status: documentScans.status })
    .from(documentScans)
    .where(and(isNotNull(documentScans.storagePath), lt(documentScans.deleteAfter, now)))
    .limit(500);
  if (due.length === 0) return { deleted: 0 };
  await removeFiles(BUCKET, due.map((d) => d.path!));
  for (const d of due) {
    await db
      .update(documentScans)
      .set({ storagePath: null, imageDeletedAt: now, status: d.status === "confirmed" ? "confirmed" : "discarded" })
      .where(eq(documentScans.id, d.id));
  }
  return { deleted: due.length };
}
