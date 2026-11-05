import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { aiConversations, aiMessages, phoneCalls, workshopHours, workshops, type CallOutcome } from "@/lib/db/schema";
import type { Feature } from "@/lib/domain/features";
import { parseWorkshopSettings, type PhoneSettings } from "@/lib/domain/workshop-settings";
import { logAiAction } from "@/lib/ai/audit";
import { detectLanguage } from "@/lib/ai/language";
import { createChatModel, type ChatModel } from "@/lib/ai/model";
import { runTurn, type StoredMessage } from "@/lib/ai/runner";
import { enforceRateLimit } from "@/lib/public-api/auth";
import { timeToMinutes, utcToZoned } from "@/lib/scheduling/time";
import { buildPhonePrompt } from "./prompt";
import { createPhoneExecutor, PHONE_TOOLS, type CallState } from "./tools";
import { canSpeak } from "./voices";

/**
 * One phone call, turn by turn. Providers (Twilio webhook, text simulator)
 * only translate their wire format into CallEvent and CallReply back; the
 * flow – greeting, AI disclosure, tools, language fallback, transfer,
 * transcript and summary – is the same for all of them.
 */

type Workshop = typeof workshops.$inferSelect;

export type CallEvent =
  | { type: "start"; provider: "twilio" | "mock"; callId: string; from: string | null; to: string | null }
  | { type: "speech"; provider: "twilio" | "mock"; callId: string; text: string | null }
  | { type: "hangup"; provider: "twilio" | "mock"; callId: string };

export type CallReply = {
  say: string;
  /** Language of `say` (picks the voice). */
  language: string;
  /** Language expected from the caller next (picks the recognizer); defaults to `language`. */
  listenLanguage?: string;
  action: "listen" | "hangup" | "transfer";
  transferTo?: string;
  callRowId: string | null;
};

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

const SAY = {
  unavailable: "Unser Telefonassistent ist gerade nicht erreichbar. Bitte rufen Sie während der Öffnungszeiten erneut an. Auf Wiederhören.",
  connecting: "Einen Moment bitte, ich verbinde Sie mit dem Team.",
  silence: "Sind Sie noch da? Wie kann ich Ihnen helfen?",
  bye: "Ich habe Sie leider nicht verstanden. Bitte rufen Sie gern noch einmal an. Auf Wiederhören.",
  tooLong: "Unser Gespräch ist schon recht lang. Ich gebe Ihr Anliegen an das Team weiter, es meldet sich bei Ihnen. Auf Wiederhören.",
  error: "Entschuldigung, gerade gibt es eine technische Störung. Bitte rufen Sie später noch einmal an.",
};

export async function isOpenNow(db: Db, workshop: Workshop, now = new Date()): Promise<boolean> {
  const local = utcToZoned(now, workshop.timezone);
  const hours = await db
    .select()
    .from(workshopHours)
    .where(and(eq(workshopHours.workshopId, workshop.id), eq(workshopHours.weekday, local.weekday)));
  return hours.some((h) => timeToMinutes(h.openTime) <= local.minutes && local.minutes < timeToMinutes(h.closeTime));
}

function settingsOf(workshop: Workshop): PhoneSettings {
  return parseWorkshopSettings(workshop.settings).phone;
}

async function loadCall(db: Db, provider: string, callId: string) {
  const [row] = await db
    .select()
    .from(phoneCalls)
    .where(and(eq(phoneCalls.provider, provider as "twilio" | "mock"), eq(phoneCalls.providerCallId, callId)));
  return row ?? null;
}

async function appendAssistant(db: Db, workshopId: string, conversationId: string, text: string) {
  await db.insert(aiMessages).values({
    conversationId, workshopId, role: "assistant", content: [{ type: "text", text }], displayText: text,
  });
}

export async function handleCallEvent(
  db: Db,
  workshop: Workshop,
  features: Set<Feature>,
  event: CallEvent,
  opts: { model?: ChatModel; now?: Date } = {}
): Promise<CallReply> {
  const now = opts.now ?? new Date();
  const settings = settingsOf(workshop);

  if (event.type === "start") {
    if (!features.has("ai_phone") || !settings.enabled) {
      return settings.transferNumber
        ? { say: SAY.connecting, language: "de", action: "transfer", transferTo: settings.transferNumber, callRowId: null }
        : { say: SAY.unavailable, language: "de", action: "hangup", callRowId: null };
    }
    await enforceRateLimit(`phone:${workshop.id}`, 300, 86_400);
    if (settings.answerMode === "outside_hours" && settings.transferNumber && (await isOpenNow(db, workshop, now))) {
      return { say: SAY.connecting, language: "de", action: "transfer", transferTo: settings.transferNumber, callRowId: null };
    }
    const existing = await loadCall(db, event.provider, event.callId);
    if (existing) {
      return { say: settings.greetingDe, language: existing.language ?? "de", action: "listen", callRowId: existing.id };
    }
    const [conversation] = await db
      .insert(aiConversations)
      .values({
        workshopId: workshop.id,
        channel: "phone",
        tokenHash: sha256(randomBytes(32).toString("hex")),
        // On the phone the AI notice is part of the greeting.
        privacyAcceptedAt: now,
        customerPhone: event.from,
        language: "de",
      })
      .returning();
    const [call] = await db
      .insert(phoneCalls)
      .values({
        workshopId: workshop.id,
        conversationId: conversation.id,
        provider: event.provider,
        providerCallId: event.callId,
        fromNumber: event.from,
        toNumber: event.to,
        language: "de",
        startedAt: now,
      })
      .returning();
    const greeting = `${settings.greetingDe} ${settings.greetingEn}`;
    await appendAssistant(db, workshop.id, conversation.id, greeting);
    await logAiAction(db, { workshopId: workshop.id, conversationId: conversation.id, channel: "phone", action: "call_started", status: "executed", input: { provider: event.provider } });
    return { say: greeting, language: "de", action: "listen", callRowId: call.id };
  }

  const call = await loadCall(db, event.provider, event.callId);
  if (!call || !call.conversationId) return { say: SAY.error, language: "de", action: "hangup", callRowId: null };

  if (event.type === "hangup") {
    await finishCall(db, workshop, call.id, { model: opts.model, now });
    return { say: "", language: call.language ?? "de", action: "hangup", callRowId: call.id };
  }
  if (call.status !== "active") return { say: "", language: call.language ?? "de", action: "hangup", callRowId: call.id };

  const conversationId = call.conversationId;
  const text = event.text?.trim().slice(0, 1000) ?? "";
  if (!text) {
    // Second silence in a row ends the call.
    const last = await db
      .select({ role: aiMessages.role, text: aiMessages.displayText })
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, conversationId))
      .orderBy(sql`${aiMessages.id} desc`)
      .limit(1);
    if (last[0]?.text === SAY.silence) {
      await finishCall(db, workshop, call.id, { outcome: call.turns === 0 ? "abandoned" : undefined, now });
      return { say: SAY.bye, language: call.language ?? "de", action: "hangup", callRowId: call.id };
    }
    await appendAssistant(db, workshop.id, conversationId, SAY.silence);
    return { say: SAY.silence, language: call.language ?? "de", action: "listen", callRowId: call.id };
  }

  if (now.getTime() - call.startedAt.getTime() > settings.maxCallMinutes * 60_000) {
    await appendAssistant(db, workshop.id, conversationId, SAY.tooLong);
    await db.update(aiConversations).set({ status: "handoff", handoffReasonDe: "Anruf zu lang – bitte zurückrufen", handoffUrgency: "normal" }).where(eq(aiConversations.id, conversationId));
    await finishCall(db, workshop, call.id, { outcome: "message", now });
    return { say: SAY.tooLong, language: "de", action: "hangup", callRowId: call.id };
  }

  const rows = await db
    .select({ role: aiMessages.role, content: aiMessages.content, displayText: aiMessages.displayText })
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversationId))
    .orderBy(asc(aiMessages.id));
  // Spoken-only lines (greeting, reprompts) are in the transcript but not
  // in the model history, which must start with the caller.
  const firstUser = rows.findIndex((r) => r.role === "user");
  const history: StoredMessage[] = (firstUser < 0 ? [] : rows.slice(firstUser))
    .filter((r, i, all) => !(r.role === "assistant" && i > 0 && all[i - 1].role === "assistant"))
    .map((r) => ({ role: r.role, content: r.content as Anthropic.Beta.BetaContentBlockParam[], displayText: r.displayText }));

  const transferAvailable = Boolean(settings.transferNumber);
  const state: CallState = { end: false, transfer: false, outcome: call.outcome, summaryDe: call.summaryDe, verifiedJobIds: call.verifiedJobIds };
  let result;
  try {
    result = await runTurn({
      model: opts.model ?? createChatModel(),
      executor: createPhoneExecutor({ db, workshop, conversationId, callId: call.id, callerNumber: call.fromNumber, transferAvailable, state, now }),
      system: buildPhonePrompt({
        workshopName: workshop.name,
        city: workshop.city,
        today: utcToZoned(now, workshop.timezone).date,
        timezone: workshop.timezone,
        callerNumber: call.fromNumber,
        transferAvailable,
      }),
      history,
      userText: text,
      tools: PHONE_TOOLS,
    });
  } catch (err) {
    console.error("[phone] turn failed", err);
    return { say: SAY.error, language: "de", action: "hangup", callRowId: call.id };
  }

  await db.insert(aiMessages).values(
    result.newMessages.map((m) => ({ conversationId, workshopId: workshop.id, role: m.role, content: m.content, displayText: m.displayText }))
  );
  const language = result.language ?? detectLanguage(text) ?? call.language ?? "de";
  // The voice must match what we say (a fallback answer to a Kurmanji
  // caller is German); the recognizer follows the caller if we can.
  // Short replies ("İyi günler!") are too short for the heuristic.
  const spoken = result.reply.length >= 40 ? detectLanguage(result.reply) : null;
  const voiceLanguage = spoken && canSpeak(spoken) ? spoken : canSpeak(language) ? language : "de";
  const listenLanguage = canSpeak(language) ? language : voiceLanguage;
  await db
    .update(aiConversations)
    .set({ language, userMessageCount: sql`${aiConversations.userMessageCount} + 1`, lastMessageAt: now, customerPhone: call.fromNumber })
    .where(eq(aiConversations.id, conversationId));
  await db
    .update(phoneCalls)
    .set({ language, turns: sql`${phoneCalls.turns} + 1`, outcome: state.outcome, summaryDe: state.summaryDe })
    .where(eq(phoneCalls.id, call.id));

  if (state.transfer && settings.transferNumber) {
    await finishCall(db, workshop, call.id, { outcome: "transferred", status: "transferred", now });
    return { say: result.reply || SAY.connecting, language: voiceLanguage, listenLanguage, action: "transfer", transferTo: settings.transferNumber, callRowId: call.id };
  }
  if (state.end) {
    await finishCall(db, workshop, call.id, { now });
    return { say: result.reply, language: voiceLanguage, listenLanguage, action: "hangup", callRowId: call.id };
  }
  return { say: result.reply, language: voiceLanguage, listenLanguage, action: "listen", callRowId: call.id };
}

const SUMMARY_TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_summary",
  description: "German summary of the phone call for the workshop.",
  strict: true,
  input_schema: { type: "object", additionalProperties: false, required: ["summary_de"], properties: { summary_de: { type: "string" } } },
};

/** Closes the call once: status, outcome, summary (generated from the transcript if the agent didn't write one). */
export async function finishCall(
  db: Db,
  workshop: Workshop,
  callRowId: string,
  opts: { outcome?: CallOutcome; status?: "completed" | "transferred"; model?: ChatModel; now?: Date } = {}
) {
  const [call] = await db.select().from(phoneCalls).where(eq(phoneCalls.id, callRowId));
  if (!call || call.endedAt) return;
  const [conversation] = call.conversationId
    ? await db.select().from(aiConversations).where(eq(aiConversations.id, call.conversationId))
    : [];
  const outcome: CallOutcome =
    opts.outcome ?? call.outcome ??
    (conversation?.status === "booked" ? "booked" : conversation?.status === "handoff" ? "message" : call.turns === 0 ? "abandoned" : "info");
  let summary = call.summaryDe ?? conversation?.summaryDe ?? null;
  if (!summary && call.turns > 0 && call.conversationId) {
    const lines = await db
      .select({ role: aiMessages.role, text: aiMessages.displayText })
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, call.conversationId))
      .orderBy(asc(aiMessages.id));
    const model = opts.model ?? createChatModel();
    if (model.name !== "offline") {
      try {
        const r = await model.respond({
          system: "Summarize this phone call between a car workshop's AI assistant and a caller in 1–3 German sentences for the workshop staff: concern, vehicle if named, result, what the team must do. Answer only via submit_summary.",
          tools: [SUMMARY_TOOL],
          messages: [{ role: "user", content: lines.filter((l) => l.text).map((l) => `${l.role === "user" ? "Anrufer" : "Assistent"}: ${l.text}`).join("\n").slice(0, 8000) }],
        });
        const block = r.content.find((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
        summary = (block?.input as { summary_de?: string } | undefined)?.summary_de?.slice(0, 1500) ?? null;
      } catch (err) {
        console.error("[phone] summary failed", err);
      }
    }
  }
  await db
    .update(phoneCalls)
    .set({ status: opts.status ?? (call.status === "active" ? "completed" : call.status), outcome, summaryDe: summary, endedAt: opts.now ?? new Date() })
    .where(eq(phoneCalls.id, callRowId));
  if (conversation) {
    await db
      .update(aiConversations)
      .set({
        summaryDe: conversation.summaryDe ?? summary,
        status: conversation.status === "open" ? (outcome === "transferred" ? "resolved" : "closed") : conversation.status,
      })
      .where(eq(aiConversations.id, conversation.id));
  }
  await logAiAction(db, { workshopId: workshop.id, conversationId: call.conversationId, channel: "phone", action: "call_ended", status: "executed", output: { outcome, turns: call.turns } });
}

/** Which workshop a provider number belongs to (Twilio "To"). */
export async function workshopForNumber(db: Db, number: string | null): Promise<Workshop | null> {
  if (!number) return null;
  const digits = number.replace(/[^0-9]/g, "");
  const all = await db.select().from(workshops);
  return all.find((w) => {
    const n = parseWorkshopSettings(w.settings).phone.number.replace(/[^0-9]/g, "");
    return n.length > 5 && n === digits;
  }) ?? null;
}
