import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { aiConversations, phoneCalls, workshops } from "@/lib/db/schema";
import { transcriptOf, type TranscriptEntry } from "@/lib/ai/chat-service";
import { parseWorkshopSettings, phoneSettingsSchema, type PhoneSettings } from "@/lib/domain/workshop-settings";
import { sql } from "drizzle-orm";

export type CallListItem = typeof phoneCalls.$inferSelect & { jobId: string | null };

export async function listCalls(): Promise<CallListItem[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select({ call: phoneCalls, jobId: aiConversations.jobId })
    .from(phoneCalls)
    .leftJoin(aiConversations, eq(aiConversations.id, phoneCalls.conversationId))
    .where(eq(phoneCalls.workshopId, workshopId))
    .orderBy(desc(phoneCalls.startedAt))
    .limit(100);
  return rows.map((r) => ({ ...r.call, jobId: r.jobId }));
}

export async function getCall(id: string): Promise<{ call: CallListItem; transcript: TranscriptEntry[]; handoffReason: string | null } | null> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select({ call: phoneCalls, jobId: aiConversations.jobId, reason: aiConversations.handoffReasonDe })
    .from(phoneCalls)
    .leftJoin(aiConversations, eq(aiConversations.id, phoneCalls.conversationId))
    .where(and(eq(phoneCalls.id, id), eq(phoneCalls.workshopId, workshopId)));
  if (!row) return null;
  return {
    call: { ...row.call, jobId: row.jobId },
    transcript: row.call.conversationId ? await transcriptOf(db, row.call.conversationId) : [],
    handoffReason: row.reason,
  };
}

export async function getPhoneSettings(): Promise<PhoneSettings> {
  const { db, workshopId } = await getStaffScope();
  const [w] = await db.select({ settings: workshops.settings }).from(workshops).where(eq(workshops.id, workshopId));
  return parseWorkshopSettings(w?.settings).phone;
}

export async function savePhoneSettings(value: unknown): Promise<PhoneSettings> {
  const parsed = phoneSettingsSchema.parse(value);
  const { db, workshopId } = await getStaffScope();
  await db
    .update(workshops)
    .set({ settings: sql`${workshops.settings} || jsonb_build_object('phone', ${JSON.stringify(parsed)}::jsonb)` })
    .where(eq(workshops.id, workshopId));
  return parsed;
}
