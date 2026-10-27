import "server-only";
import type { Db } from "@/lib/db/client";
import { aiAuditLog } from "@/lib/db/schema";
import { aiConfig } from "./config";
import { redact } from "./redact";

/**
 * Audit trail of what the assistant did (EU AI Act transparency, DSGVO
 * accountability): every tool call with its outcome. Inputs/outputs are
 * stored with names, phone numbers, e-mails and plates masked. Logging
 * never breaks the conversation.
 */
export async function logAiAction(
  db: Db,
  entry: {
    workshopId: string;
    conversationId: string | null;
    channel: "chat" | "phone" | "werkplan" | "mobile" | "system";
    action: string;
    status: "proposed" | "executed" | "rejected" | "failed";
    input?: unknown;
    output?: unknown;
  }
) {
  try {
    await db.insert(aiAuditLog).values({
      workshopId: entry.workshopId,
      conversationId: entry.conversationId,
      channel: entry.channel,
      action: entry.action,
      status: entry.status,
      model: aiConfig.model,
      input: entry.input === undefined ? null : redact(entry.input),
      output: entry.output === undefined ? null : redact(entry.output),
    });
  } catch (err) {
    console.error("[ai-audit]", err);
  }
}
