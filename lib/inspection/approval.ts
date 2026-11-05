import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { customers, inspectionFindings, jobs, workshops } from "@/lib/db/schema";
import { verifyLinkToken } from "@/lib/notifications/links";
import { utcToZoned } from "@/lib/scheduling/time";
import { signedUrls } from "@/lib/storage/media";

/**
 * Customer side of the approval link (/f/[token]): the token names the
 * job; the page shows every finding the Meister sent, the customer
 * approves or declines each one. A decision is final and lands in the job
 * (status on the finding + a line in the job notes).
 */

export type ApprovalItem = {
  id: string;
  urgency: "red" | "yellow" | "green";
  text: string;
  priceMinCents: number | null;
  priceMaxCents: number | null;
  status: "sent" | "approved" | "declined";
  decidedAt: Date | null;
  photos: string[];
};

export type ApprovalView = {
  jobId: string;
  workshopId: string;
  workshop: { name: string; phone: string | null; timezone: string };
  /** Page chrome is DE/EN; item texts are in the customer's own language. */
  uiLanguage: "de" | "en";
  textLanguage: string;
  vehicle: string;
  licensePlate: string;
  customerName: string;
  items: ApprovalItem[];
};

export async function loadApprovalView(db: Db, token: string, now = new Date()): Promise<ApprovalView | null> {
  const link = verifyLinkToken(token, "approval", now);
  if (!link) return null;
  const [row] = await db
    .select({ job: jobs, workshop: workshops, language: customers.preferredLanguage })
    .from(jobs)
    .innerJoin(workshops, eq(workshops.id, jobs.workshopId))
    .leftJoin(customers, eq(customers.id, jobs.customerId))
    .where(eq(jobs.id, link.id));
  if (!row || row.job.status === "storniert") return null;
  const findings = await db
    .select()
    .from(inspectionFindings)
    .where(and(eq(inspectionFindings.jobId, row.job.id), inArray(inspectionFindings.status, ["sent", "approved", "declined"])))
    .orderBy(asc(inspectionFindings.createdAt));
  const urls = await signedUrls("inspection-media", findings.flatMap((f) => f.photoPaths), 1800).catch(() => new Map<string, string>());
  const language = row.language ?? "de";
  return {
    jobId: row.job.id,
    workshopId: row.job.workshopId,
    workshop: { name: row.workshop.name, phone: row.workshop.phone, timezone: row.workshop.timezone },
    uiLanguage: language === "de" ? "de" : "en",
    textLanguage: language,
    vehicle: `${row.job.vehicleMake} ${row.job.vehicleModel}`,
    licensePlate: row.job.licensePlate,
    customerName: row.job.customerName,
    items: findings.map((f) => ({
      id: f.id,
      urgency: f.urgency,
      text: f.customerText ?? f.customerTextDe ?? f.titleDe ?? "",
      priceMinCents: f.priceMinCents,
      priceMaxCents: f.priceMaxCents,
      status: f.status as ApprovalItem["status"],
      decidedAt: f.decidedAt,
      photos: f.photoPaths.map((p) => urls.get(p)).filter((u): u is string => !!u),
    })),
  };
}

export type DecisionResult = { ok: true } | { ok: false; reason: "invalid" | "already_decided" };

export async function decideFinding(
  db: Db,
  token: string,
  findingId: string,
  decision: "approved" | "declined",
  now = new Date()
): Promise<DecisionResult> {
  const view = await loadApprovalView(db, token, now);
  const item = view?.items.find((i) => i.id === findingId);
  if (!view || !item) return { ok: false, reason: "invalid" };
  if (item.status !== "sent" || item.urgency === "green") return { ok: false, reason: "already_decided" };
  const updated = await db
    .update(inspectionFindings)
    .set({ status: decision, decidedAt: now })
    .where(and(eq(inspectionFindings.id, findingId), eq(inspectionFindings.status, "sent")))
    .returning({ title: inspectionFindings.titleDe });
  if (updated.length === 0) return { ok: false, reason: "already_decided" };
  const local = utcToZoned(now, view.workshop.timezone);
  const label = decision === "approved" ? "freigegeben" : "abgelehnt";
  const line = `[Freigabe] Kunde hat „${updated[0].title ?? "Befund"}“ online ${label} (${local.date.split("-").reverse().join(".")} ${local.time}).`;
  await db
    .update(jobs)
    .set({ notes: sql`concat_ws(E'\n', ${jobs.notes}, ${line}::text)` })
    .where(eq(jobs.id, view.jobId));
  return { ok: true };
}
