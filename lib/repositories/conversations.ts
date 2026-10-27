import "server-only";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { getStaffScope } from "@/lib/db/staff-client";
import { aiConversations } from "@/lib/db/schema";
import { transcriptOf, type TranscriptEntry } from "@/lib/ai/chat-service";

export type ConversationView = {
  id: string;
  status: string;
  language: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  summaryDe: string | null;
  handoffReasonDe: string | null;
  handoffUrgency: "normal" | "urgent" | null;
  createdAt: string;
  lastMessageAt: string;
  transcript: TranscriptEntry[];
};

async function toView(row: typeof aiConversations.$inferSelect): Promise<ConversationView> {
  const { db } = await getStaffScope();
  return {
    id: row.id,
    status: row.status,
    language: row.language,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerEmail: row.customerEmail,
    summaryDe: row.summaryDe,
    handoffReasonDe: row.handoffReasonDe,
    handoffUrgency: row.handoffUrgency,
    createdAt: row.createdAt.toISOString(),
    lastMessageAt: row.lastMessageAt.toISOString(),
    transcript: await transcriptOf(db, row.id),
  };
}

/** The AI chat that produced a job, if any. */
export async function getConversationForJob(jobId: string): Promise<ConversationView | null> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select()
    .from(aiConversations)
    .where(and(eq(aiConversations.workshopId, workshopId), eq(aiConversations.jobId, jobId)))
    .limit(1);
  return row ? toView(row) : null;
}

/** Customers the assistant handed over to the team, oldest-urgent first. */
export async function listOpenHandoffs(): Promise<ConversationView[]> {
  const { db, workshopId } = await getStaffScope();
  const rows = await db
    .select()
    .from(aiConversations)
    .where(and(eq(aiConversations.workshopId, workshopId), eq(aiConversations.status, "handoff")))
    .orderBy(desc(aiConversations.handoffUrgency), desc(aiConversations.lastMessageAt))
    .limit(50);
  return Promise.all(rows.map(toView));
}

export async function resolveHandoff(id: string): Promise<void> {
  const { db, workshopId, staff } = await getStaffScope();
  const [row] = await db
    .update(aiConversations)
    .set({ status: "resolved", resolvedAt: new Date(), resolvedBy: staff.userId })
    .where(
      and(
        eq(aiConversations.id, id),
        eq(aiConversations.workshopId, workshopId),
        inArray(aiConversations.status, ["handoff"])
      )
    )
    .returning({ id: aiConversations.id });
  if (!row) throw new Error("Rückrufwunsch nicht gefunden.");
}

export async function countOpenHandoffs(): Promise<number> {
  const { db, workshopId } = await getStaffScope();
  const [row] = await db
    .select({ n: count() })
    .from(aiConversations)
    .where(and(eq(aiConversations.workshopId, workshopId), eq(aiConversations.status, "handoff")));
  return row?.n ?? 0;
}
