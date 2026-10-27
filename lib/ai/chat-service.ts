import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db/client";
import { aiConversations, aiMessages, workshops } from "@/lib/db/schema";
import { ApiError, enforceRateLimit } from "@/lib/public-api/auth";
import { utcToZoned } from "@/lib/scheduling/time";
import { aiConfig } from "./config";
import { detectLanguage, isRtl } from "./language";
import { createChatModel, type ChatModel } from "./model";
import { buildSystemPrompt } from "./prompts";
import { runTurn, type StoredMessage } from "./runner";
import { createToolExecutor, type TurnUi } from "./tools";

type Workshop = typeof workshops.$inferSelect;

export type ChatReply = {
  conversationId: string;
  /** Returned once, when the conversation is created; the widget keeps it. */
  token?: string;
  reply: string;
  ui: TurnUi;
  language: string | null;
  dir: "ltr" | "rtl";
  status: string;
};

export type TranscriptEntry = { role: "user" | "assistant"; text: string; at: string };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function sameHash(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** IP is never stored; a daily-salted hash allows spotting abuse within a day. */
function ipHash(ip: string, workshopId: string) {
  return sha256(`${ip}|${workshopId}|${new Date().toISOString().slice(0, 10)}`);
}

async function loadConversation(db: Db, workshopId: string, id: string, token: string) {
  const [conversation] = await db
    .select()
    .from(aiConversations)
    .where(and(eq(aiConversations.id, id), eq(aiConversations.workshopId, workshopId)));
  if (!conversation || !sameHash(conversation.tokenHash, sha256(token))) {
    throw new ApiError(404, "conversation_not_found", "Gespräch nicht gefunden. Bitte starten Sie ein neues.");
  }
  return conversation;
}

const LIMIT_REPLY =
  "Dieses Gespräch ist sehr lang geworden. Bitte rufen Sie uns an oder starten Sie ein neues Gespräch – wir helfen gern weiter.";

/**
 * One customer message in the website chat. Creates the conversation on
 * the first message (requires the privacy notice to be accepted), enforces
 * abuse and cost limits, runs the assistant and persists the turn.
 */
export async function handleChatMessage(input: {
  db: Db;
  workshop: Workshop;
  ip: string;
  message: string;
  conversationId?: string | null;
  token?: string | null;
  privacyAccepted?: boolean;
  model?: ChatModel;
}): Promise<ChatReply> {
  const { db, workshop, ip } = input;
  const text = input.message.trim();
  if (!text) throw new ApiError(400, "empty_message", "Bitte geben Sie eine Nachricht ein.");
  if (text.length > aiConfig.maxMessageChars) {
    throw new ApiError(400, "message_too_long", `Bitte fassen Sie sich kürzer (max. ${aiConfig.maxMessageChars} Zeichen).`);
  }

  await enforceRateLimit(`chat-msg:${workshop.id}:${ip}`, 20, 600);
  await enforceRateLimit(`chat-day:${workshop.id}`, aiConfig.dailyMessageLimit, 86_400);

  let token: string | undefined;
  let conversation;
  if (input.conversationId && input.token) {
    conversation = await loadConversation(db, workshop.id, input.conversationId, input.token);
  } else {
    if (!input.privacyAccepted) {
      throw new ApiError(400, "privacy_required", "Bitte bestätigen Sie zuerst den Datenschutzhinweis.");
    }
    await enforceRateLimit(`chat-start:${workshop.id}:${ip}`, 6, 3600);
    token = randomBytes(32).toString("base64url");
    [conversation] = await db
      .insert(aiConversations)
      .values({
        workshopId: workshop.id,
        tokenHash: sha256(token),
        privacyAcceptedAt: new Date(),
        ipHash: ipHash(ip, workshop.id),
        language: detectLanguage(text),
      })
      .returning();
  }

  const detected = detectLanguage(text);
  if (conversation.userMessageCount >= aiConfig.maxUserMessages) {
    return {
      conversationId: conversation.id,
      token,
      reply: LIMIT_REPLY,
      ui: {},
      language: conversation.language,
      dir: isRtl(conversation.language) ? "rtl" : "ltr",
      status: conversation.status,
    };
  }

  const historyRows = await db
    .select({ role: aiMessages.role, content: aiMessages.content, displayText: aiMessages.displayText })
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversation.id))
    .orderBy(asc(aiMessages.id));
  const history: StoredMessage[] = historyRows.map((r) => ({
    role: r.role,
    content: r.content as Anthropic.Beta.BetaContentBlockParam[],
    displayText: r.displayText,
  }));

  const now = new Date();
  const result = await runTurn({
    model: input.model ?? createChatModel(),
    executor: createToolExecutor({ db, workshop, conversationId: conversation.id, now }),
    system: buildSystemPrompt({
      workshopName: workshop.name,
      city: workshop.city,
      today: utcToZoned(now, workshop.timezone).date,
      timezone: workshop.timezone,
    }),
    history,
    userText: text,
  });

  await db.insert(aiMessages).values(
    result.newMessages.map((m) => ({
      conversationId: conversation.id,
      workshopId: workshop.id,
      role: m.role,
      content: m.content,
      displayText: m.displayText,
    }))
  );

  // The model's reported language (with a booking/handoff) wins over the
  // per-message guess; the guess still follows a customer who switches.
  const language = result.language ?? detected ?? conversation.language;
  const [updated] = await db
    .update(aiConversations)
    .set({
      language,
      userMessageCount: sql`${aiConversations.userMessageCount} + 1`,
      lastMessageAt: now,
    })
    .where(eq(aiConversations.id, conversation.id))
    .returning({ status: aiConversations.status });

  return {
    conversationId: conversation.id,
    token,
    reply: result.reply,
    ui: result.ui,
    language,
    dir: isRtl(language) ? "rtl" : "ltr",
    status: updated.status,
  };
}

/** What the customer saw, for restoring the widget after a page reload. */
export async function getCustomerTranscript(input: {
  db: Db;
  workshop: Workshop;
  conversationId: string;
  token: string;
}): Promise<{ status: string; language: string | null; dir: "ltr" | "rtl"; messages: TranscriptEntry[] }> {
  const conversation = await loadConversation(input.db, input.workshop.id, input.conversationId, input.token);
  return {
    status: conversation.status,
    language: conversation.language,
    dir: isRtl(conversation.language) ? "rtl" : "ltr",
    messages: await transcriptOf(input.db, conversation.id),
  };
}

export async function transcriptOf(db: Db, conversationId: string): Promise<TranscriptEntry[]> {
  const rows = await db
    .select({ role: aiMessages.role, text: aiMessages.displayText, at: aiMessages.createdAt })
    .from(aiMessages)
    .where(and(eq(aiMessages.conversationId, conversationId), isNotNull(aiMessages.displayText)))
    .orderBy(asc(aiMessages.id));
  return rows.map((r) => ({ role: r.role, text: r.text!, at: r.at.toISOString() }));
}
