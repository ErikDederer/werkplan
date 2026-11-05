import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  customers,
  inspectionFindings,
  jobVoiceNotes,
  jobs,
  notifications,
  services,
  vehicles,
  type FindingStatus,
  type FindingUrgency,
} from "@/lib/db/schema";
import type { Feature } from "@/lib/domain/features";
import { generateFindingText, summarizeVoiceNote } from "@/lib/ai/inspection";
import { createTranscriber } from "@/lib/ai/speech";
import { ApiError } from "@/lib/public-api/auth";
import { utcToZoned } from "@/lib/scheduling/time";
import {
  AUDIO_TYPES,
  extensionFor,
  IMAGE_TYPES,
  isStorageConfigured,
  putFile,
  readFile,
  signedUrls,
  StorageUnavailableError,
} from "@/lib/storage/media";

/**
 * Digital inspection (phase 4): findings with photos and voice notes from
 * the mobile app, AI customer texts, review by the Meister, approval link
 * through the outbox. Used by the mobile API, WerkPlan actions and the
 * customer page; every function takes the workshop explicitly.
 */

const BUCKET = "inspection-media";
export const MAX_PHOTOS = 6;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export type Actor = { userId: string | null; workshopId: string; role: "owner" | "meister" | "mechanic"; mechanicId: string | null };

export type FindingView = {
  id: string;
  jobId: string;
  urgency: FindingUrgency;
  status: FindingStatus;
  aiStatus: string;
  note: string | null;
  transcript: string | null;
  transcriptSimulated: boolean;
  titleDe: string | null;
  customerText: string | null;
  customerTextDe: string | null;
  customerLanguage: string | null;
  serviceId: string | null;
  serviceName: string | null;
  priceMinCents: number | null;
  priceMaxCents: number | null;
  photos: { path: string; url: string | null }[];
  voiceUrl: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  createdAt: string;
};

export type VoiceNoteView = {
  id: string;
  status: string;
  transcript: string | null;
  transcriptSimulated: boolean;
  summaryDe: string | null;
  durationSeconds: number | null;
  audioUrl: string | null;
  createdAt: string;
};

async function jobFor(db: Db, actor: Actor, jobId: string) {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.workshopId, actor.workshopId)));
  if (!job) throw new ApiError(404, "job_not_found", "Auftrag nicht gefunden.");
  if (actor.role === "mechanic" && job.mechanicId !== actor.mechanicId) {
    throw new ApiError(403, "forbidden", "Befunde nur für eigene Aufträge.");
  }
  if (job.status === "storniert") throw new ApiError(409, "job_cancelled", "Der Auftrag ist storniert.");
  return job;
}

function checkFile(file: File, allowed: string[], label: string) {
  if (!allowed.includes(file.type)) throw new ApiError(415, "unsupported_type", `${label}: Dateityp ${file.type || "unbekannt"} wird nicht unterstützt.`);
  if (file.size > MAX_FILE_BYTES) throw new ApiError(413, "too_large", `${label} ist zu groß (max. 15 MB).`);
}

// ---------------------------------------------------------------------------
// Findings
// ---------------------------------------------------------------------------

export async function createFinding(
  db: Db,
  actor: Actor,
  jobId: string,
  input: { urgency: FindingUrgency; note: string | null; photos: File[]; audio: File | null }
): Promise<string> {
  if (!isStorageConfigured()) throw new StorageUnavailableError();
  const job = await jobFor(db, actor, jobId);
  if (input.photos.length > MAX_PHOTOS) throw new ApiError(400, "too_many_photos", `Höchstens ${MAX_PHOTOS} Fotos pro Befund.`);
  if (!input.note && !input.audio && input.photos.length === 0) {
    throw new ApiError(400, "empty_finding", "Bitte Foto, Notiz oder Sprachnotiz hinzufügen.");
  }
  input.photos.forEach((p, i) => checkFile(p, IMAGE_TYPES, `Foto ${i + 1}`));
  if (input.audio) checkFile(input.audio, AUDIO_TYPES, "Sprachnotiz");

  const id = randomUUID();
  const base = `${actor.workshopId}/jobs/${job.id}/findings/${id}`;
  const photoPaths: string[] = [];
  for (const [i, photo] of input.photos.entries()) {
    const path = `${base}/photo-${i + 1}.${extensionFor(photo.type)}`;
    await putFile(BUCKET, path, new Uint8Array(await photo.arrayBuffer()), photo.type);
    photoPaths.push(path);
  }
  let voicePath: string | null = null;
  if (input.audio) {
    voicePath = `${base}/voice.${extensionFor(input.audio.type)}`;
    await putFile(BUCKET, voicePath, new Uint8Array(await input.audio.arrayBuffer()), input.audio.type);
  }

  const [customer] = job.customerId
    ? await db.select({ lang: customers.preferredLanguage }).from(customers).where(eq(customers.id, job.customerId))
    : [];
  await db.insert(inspectionFindings).values({
    id,
    workshopId: actor.workshopId,
    jobId: job.id,
    createdBy: actor.userId,
    mechanicId: actor.mechanicId ?? job.mechanicId,
    urgency: input.urgency,
    note: input.note,
    voicePath,
    photoPaths,
    customerLanguage: customer?.lang ?? "de",
    aiStatus: "pending",
  });
  return id;
}

/** STT for the voice note, then the AI customer text and catalog price. Runs after the response. */
export async function processFinding(db: Db, findingId: string, features: Set<Feature>): Promise<void> {
  const [finding] = await db.select().from(inspectionFindings).where(eq(inspectionFindings.id, findingId));
  if (!finding) return;
  const ai = features.has("ai_inspection_text");
  try {
    let transcript = finding.transcript;
    let simulated = finding.transcriptSimulated;
    if (ai && finding.voicePath && !transcript) {
      const audio = await readFile(BUCKET, finding.voicePath);
      const t = await createTranscriber().transcribe({
        bytes: audio.bytes,
        type: audio.type || "audio/mp4",
        filename: finding.voicePath.split("/").pop() ?? "voice.m4a",
      });
      transcript = t.text;
      simulated = t.simulated;
    }
    const note = [finding.note, transcript].filter(Boolean).join("\n");
    if (!ai || !note) {
      await db
        .update(inspectionFindings)
        .set({ transcript, transcriptSimulated: simulated, aiStatus: "skipped", titleDe: finding.titleDe ?? (note.slice(0, 80) || null) })
        .where(eq(inspectionFindings.id, findingId));
      return;
    }
    await writeFindingText(db, finding.id, note, transcript, simulated);
  } catch (err) {
    console.error("[inspection] processing failed", findingId, err);
    await db.update(inspectionFindings).set({ aiStatus: "failed" }).where(eq(inspectionFindings.id, findingId));
  }
}

async function writeFindingText(db: Db, findingId: string, note: string, transcript: string | null, simulated: boolean) {
  const [row] = await db
    .select({ finding: inspectionFindings, job: jobs, vehicle: vehicles })
    .from(inspectionFindings)
    .innerJoin(jobs, eq(jobs.id, inspectionFindings.jobId))
    .leftJoin(vehicles, eq(vehicles.id, jobs.vehicleId))
    .where(eq(inspectionFindings.id, findingId));
  if (!row) return;
  const catalog = await db
    .select({
      id: services.id, nameDe: services.nameDe, category: services.category,
      priceMinCents: services.priceMinCents, priceMaxCents: services.priceMaxCents,
    })
    .from(services)
    .where(and(eq(services.workshopId, row.finding.workshopId), eq(services.active, true)))
    .orderBy(asc(services.sortOrder));
  const text = await generateFindingText(db, {
    workshopId: row.finding.workshopId,
    urgency: row.finding.urgency,
    note,
    vehicle: {
      make: row.job.vehicleMake,
      model: row.job.vehicleModel,
      year: row.vehicle?.modelYear ?? null,
      mileageKm: row.job.mileageKm ?? row.vehicle?.mileageKm ?? null,
    },
    language: row.finding.customerLanguage ?? "de",
    catalog,
  });
  const service = text?.serviceId ? catalog.find((s) => s.id === text.serviceId) : undefined;
  await db
    .update(inspectionFindings)
    .set({
      transcript,
      transcriptSimulated: simulated,
      aiStatus: text ? "done" : "offline",
      titleDe: text?.titleDe ?? row.finding.titleDe ?? note.slice(0, 80),
      customerText: text?.customerText ?? row.finding.customerText,
      customerTextDe: text?.customerTextDe ?? row.finding.customerTextDe,
      serviceId: service?.id ?? row.finding.serviceId,
      priceMinCents: service ? service.priceMinCents : row.finding.priceMinCents,
      priceMaxCents: service ? service.priceMaxCents : row.finding.priceMaxCents,
    })
    .where(eq(inspectionFindings.id, findingId));
}

/** Meister: "Text neu erzeugen" (e.g. after editing the technical note). */
export async function regenerateFindingText(db: Db, workshopId: string, findingId: string) {
  const [f] = await db
    .select()
    .from(inspectionFindings)
    .where(and(eq(inspectionFindings.id, findingId), eq(inspectionFindings.workshopId, workshopId)));
  if (!f) throw new ApiError(404, "not_found", "Befund nicht gefunden.");
  const note = [f.note, f.transcript].filter(Boolean).join("\n");
  if (!note) throw new ApiError(400, "empty_note", "Kein technischer Text vorhanden.");
  await writeFindingText(db, f.id, note, f.transcript, f.transcriptSimulated);
}

export async function listFindings(db: Db, workshopId: string, jobId: string): Promise<FindingView[]> {
  const rows = await db
    .select({ f: inspectionFindings, serviceName: services.nameDe })
    .from(inspectionFindings)
    .leftJoin(services, eq(services.id, inspectionFindings.serviceId))
    .where(and(eq(inspectionFindings.workshopId, workshopId), eq(inspectionFindings.jobId, jobId)))
    .orderBy(asc(inspectionFindings.createdAt));
  const paths = rows.flatMap((r) => [...r.f.photoPaths, ...(r.f.voicePath ? [r.f.voicePath] : [])]);
  const urls = await signedUrls(BUCKET, paths).catch(() => new Map<string, string>());
  return rows.map(({ f, serviceName }) => ({
    id: f.id,
    jobId: f.jobId,
    urgency: f.urgency,
    status: f.status,
    aiStatus: f.aiStatus,
    note: f.note,
    transcript: f.transcript,
    transcriptSimulated: f.transcriptSimulated,
    titleDe: f.titleDe,
    customerText: f.customerText,
    customerTextDe: f.customerTextDe,
    customerLanguage: f.customerLanguage,
    serviceId: f.serviceId,
    serviceName,
    priceMinCents: f.priceMinCents,
    priceMaxCents: f.priceMaxCents,
    photos: f.photoPaths.map((p) => ({ path: p, url: urls.get(p) ?? null })),
    voiceUrl: f.voicePath ? urls.get(f.voicePath) ?? null : null,
    sentAt: f.sentAt?.toISOString() ?? null,
    decidedAt: f.decidedAt?.toISOString() ?? null,
    createdAt: f.createdAt.toISOString(),
  }));
}

export type FindingPatch = {
  urgency?: FindingUrgency;
  titleDe?: string | null;
  customerText?: string | null;
  customerTextDe?: string | null;
  serviceId?: string | null;
  priceMinCents?: number | null;
  priceMaxCents?: number | null;
  withdrawn?: boolean;
};

/** Meister edits before sending; decided findings are final. */
export async function updateFinding(db: Db, workshopId: string, findingId: string, patch: FindingPatch) {
  const [f] = await db
    .select()
    .from(inspectionFindings)
    .where(and(eq(inspectionFindings.id, findingId), eq(inspectionFindings.workshopId, workshopId)));
  if (!f) throw new ApiError(404, "not_found", "Befund nicht gefunden.");
  if (f.status === "approved" || f.status === "declined") {
    throw new ApiError(409, "decided", "Der Kunde hat bereits entschieden.");
  }
  const values: Partial<typeof inspectionFindings.$inferInsert> = {};
  if (patch.urgency) values.urgency = patch.urgency;
  if (patch.titleDe !== undefined) values.titleDe = patch.titleDe;
  if (patch.customerText !== undefined) values.customerText = patch.customerText;
  if (patch.customerTextDe !== undefined) values.customerTextDe = patch.customerTextDe;
  if (patch.serviceId !== undefined) {
    if (patch.serviceId) {
      const [s] = await db
        .select()
        .from(services)
        .where(and(eq(services.id, patch.serviceId), eq(services.workshopId, workshopId)));
      if (!s) throw new ApiError(400, "unknown_service", "Leistung nicht im Katalog.");
      values.serviceId = s.id;
      values.priceMinCents = s.priceMinCents;
      values.priceMaxCents = s.priceMaxCents;
    } else {
      values.serviceId = null;
    }
  }
  if (patch.priceMinCents !== undefined) values.priceMinCents = patch.priceMinCents;
  if (patch.priceMaxCents !== undefined) values.priceMaxCents = patch.priceMaxCents;
  if (patch.withdrawn !== undefined) values.status = patch.withdrawn ? "withdrawn" : f.sentAt ? "sent" : "draft";
  await db.update(inspectionFindings).set(values).where(eq(inspectionFindings.id, findingId));
}

/** Mechanic may delete their own unsent finding. */
export async function deleteFinding(db: Db, actor: Actor, findingId: string) {
  const [f] = await db
    .select()
    .from(inspectionFindings)
    .where(and(eq(inspectionFindings.id, findingId), eq(inspectionFindings.workshopId, actor.workshopId)));
  if (!f) throw new ApiError(404, "not_found", "Befund nicht gefunden.");
  if (f.status !== "draft") throw new ApiError(409, "already_sent", "Bereits an den Kunden geschickt.");
  if (actor.role === "mechanic" && f.createdBy !== actor.userId) throw new ApiError(403, "forbidden", "Nur eigene Befunde.");
  await db.delete(inspectionFindings).where(eq(inspectionFindings.id, findingId));
}

/**
 * Sends the chosen findings to the customer: marks them 'sent' and
 * enqueues one approval_request (outbox, decision 19). Green findings
 * are informational and may go along.
 */
export async function sendApprovalRequest(
  db: Db,
  workshopId: string,
  userId: string | null,
  jobId: string,
  findingIds: string[],
  now = new Date()
): Promise<{ sent: number }> {
  if (findingIds.length === 0) throw new ApiError(400, "nothing_selected", "Bitte mindestens einen Befund auswählen.");
  const [job] = await db.select().from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.workshopId, workshopId)));
  if (!job) throw new ApiError(404, "job_not_found", "Auftrag nicht gefunden.");
  if (!job.customerId) throw new ApiError(409, "no_customer", "Dem Auftrag ist kein Kunde zugeordnet.");
  const rows = await db
    .select()
    .from(inspectionFindings)
    .where(and(eq(inspectionFindings.jobId, jobId), inArray(inspectionFindings.id, findingIds)));
  const sendable = rows.filter((r) => r.status === "draft" || r.status === "sent");
  const missingText = sendable.filter((r) => !r.customerText?.trim());
  if (missingText.length) throw new ApiError(400, "missing_text", "Bitte für jeden Befund einen Text für den Kunden eintragen.");
  if (sendable.length === 0) throw new ApiError(409, "nothing_to_send", "Keine offenen Befunde ausgewählt.");

  await db.transaction(async (tx) => {
    await tx
      .update(inspectionFindings)
      .set({ status: "sent", sentAt: now, sentBy: userId })
      .where(inArray(inspectionFindings.id, sendable.map((r) => r.id)));
    await tx
      .insert(notifications)
      .values({
        workshopId,
        customerId: job.customerId,
        jobId: job.id,
        vehicleId: job.vehicleId,
        event: "approval_request",
        dedupeKey: `approval:${job.id}:${Math.floor(now.getTime() / 1000)}`,
        scheduledFor: now,
        payload: { startsAt: job.startsAt.toISOString(), findingCount: sendable.length },
      })
      .onConflictDoNothing();
  });
  return { sent: sendable.length };
}

// ---------------------------------------------------------------------------
// Voice notes as job notes
// ---------------------------------------------------------------------------

export async function createVoiceNote(
  db: Db,
  actor: Actor,
  jobId: string,
  audio: File,
  durationSeconds: number | null
): Promise<string> {
  if (!isStorageConfigured()) throw new StorageUnavailableError();
  const job = await jobFor(db, actor, jobId);
  checkFile(audio, AUDIO_TYPES, "Sprachnotiz");
  const id = randomUUID();
  const path = `${actor.workshopId}/jobs/${job.id}/voice/${id}.${extensionFor(audio.type)}`;
  await putFile(BUCKET, path, new Uint8Array(await audio.arrayBuffer()), audio.type);
  await db.insert(jobVoiceNotes).values({
    id,
    workshopId: actor.workshopId,
    jobId: job.id,
    createdBy: actor.userId,
    mechanicId: actor.mechanicId,
    audioPath: path,
    durationSeconds: durationSeconds === null ? null : Math.min(600, Math.max(0, Math.round(durationSeconds))),
  });
  return id;
}

/** Transcribe, summarize in German and append the summary to the job notes. */
export async function processVoiceNote(db: Db, noteId: string, features: Set<Feature>, timezone: string): Promise<void> {
  const [note] = await db.select().from(jobVoiceNotes).where(eq(jobVoiceNotes.id, noteId));
  if (!note) return;
  if (!features.has("ai_inspection_text")) {
    await db.update(jobVoiceNotes).set({ status: "done" }).where(eq(jobVoiceNotes.id, noteId));
    return;
  }
  try {
    const audio = await readFile(BUCKET, note.audioPath);
    const t = await createTranscriber().transcribe({
      bytes: audio.bytes,
      type: audio.type || "audio/mp4",
      filename: note.audioPath.split("/").pop() ?? "voice.m4a",
    });
    const summary = t.text ? await summarizeVoiceNote(db, note.workshopId, t.text) : null;
    await db
      .update(jobVoiceNotes)
      .set({ transcript: t.text, transcriptSimulated: t.simulated, language: t.language, summaryDe: summary, status: "done" })
      .where(eq(jobVoiceNotes.id, noteId));
    const line = `[Sprachnotiz ${utcToZoned(note.createdAt, timezone).time}${t.simulated ? ", simuliert" : ""}] ${summary ?? t.text}`;
    await db
      .update(jobs)
      .set({ notes: sql`concat_ws(E'\n', ${jobs.notes}, ${line.slice(0, 1100)}::text)` })
      .where(eq(jobs.id, note.jobId));
  } catch (err) {
    console.error("[inspection] voice note failed", noteId, err);
    await db.update(jobVoiceNotes).set({ status: "failed" }).where(eq(jobVoiceNotes.id, noteId));
  }
}

export async function listVoiceNotes(db: Db, workshopId: string, jobId: string): Promise<VoiceNoteView[]> {
  const rows = await db
    .select()
    .from(jobVoiceNotes)
    .where(and(eq(jobVoiceNotes.workshopId, workshopId), eq(jobVoiceNotes.jobId, jobId)))
    .orderBy(asc(jobVoiceNotes.createdAt));
  const urls = await signedUrls(BUCKET, rows.map((r) => r.audioPath)).catch(() => new Map<string, string>());
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    transcript: r.transcript,
    transcriptSimulated: r.transcriptSimulated,
    summaryDe: r.summaryDe,
    durationSeconds: r.durationSeconds,
    audioUrl: urls.get(r.audioPath) ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
