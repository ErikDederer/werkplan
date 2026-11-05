import "server-only";
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { notificationTranslations } from "@/lib/db/schema";
import { createChatModel, type ChatModel } from "@/lib/ai/model";
import { hasModelCredentials } from "@/lib/ai/config";
import { logAiAction } from "@/lib/ai/audit";
import { placeholdersIn, type Template } from "./templates";

/**
 * Template text → customer language. Only template text is sent to the
 * model — placeholders stay as {{…}} and are filled in afterwards — so no
 * customer data leaves the system for a translation. Results are cached
 * per workshop and source text; a translation that loses or invents a
 * placeholder is rejected and the caller falls back to English.
 */

export const LANGUAGE_NAMES: Record<string, string> = {
  tr: "Turkish", ru: "Russian", uk: "Ukrainian", pl: "Polish", ar: "Arabic", ro: "Romanian",
  it: "Italian", el: "Greek", hr: "Croatian", sr: "Serbian (Latin script)", bs: "Bosnian",
  bg: "Bulgarian", sq: "Albanian", fa: "Persian (Farsi)", ku: "Kurdish (Kurmanji, Latin script)",
  vi: "Vietnamese", es: "Spanish", fr: "French",
};

const TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_translation",
  description: "Return the translated message.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["subject", "body"],
    properties: {
      subject: { type: ["string", "null"], description: "Translated subject, or null if the source has none." },
      body: { type: "string", description: "Translated body." },
    },
  },
};

const SYSTEM = `You translate customer messages of a German car repair workshop (Kfz-Werkstatt).
Rules:
- Keep every placeholder like {{datum}} exactly as it is – same spelling, same count. Never translate or remove them.
- Keep line breaks and paragraph structure.
- Use the polite form of address customary in the target language.
- Keep German technical terms that customers in Germany know by that name (HU/AU, TÜV) and add a short explanation only if the source does.
- Output only through the submit_translation tool.`;

export function sourceHash(t: Template): string {
  return createHash("sha256").update(`${t.subject ?? ""}\u0000${t.body}`).digest("hex");
}

export function canTranslate(): boolean {
  return hasModelCredentials();
}

export async function translateTemplate(
  db: Db,
  workshopId: string,
  language: string,
  source: Template,
  model: ChatModel = createChatModel()
): Promise<Template | null> {
  const name = LANGUAGE_NAMES[language];
  if (!name) return null;
  const hash = sourceHash(source);

  const [cached] = await db
    .select()
    .from(notificationTranslations)
    .where(
      and(
        eq(notificationTranslations.workshopId, workshopId),
        eq(notificationTranslations.sourceHash, hash),
        eq(notificationTranslations.language, language)
      )
    );
  if (cached) return { subject: cached.subject, body: cached.body };

  let result: Template | null = null;
  try {
    const response = await model.respond({
      system: SYSTEM,
      tools: [TOOL],
      messages: [
        {
          role: "user",
          content: `Translate from German into ${name}.\n\nSubject: ${source.subject ?? "(none)"}\n\nBody:\n${source.body}`,
        },
      ],
    });
    const call = response.content.find(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === TOOL.name
    );
    const input = call?.input as { subject?: string | null; body?: string } | undefined;
    if (input?.body) {
      const candidate: Template = { subject: source.subject ? (input.subject ?? null) : null, body: input.body };
      const same = (a: string, b: string) => placeholdersIn(a).join() === placeholdersIn(b).join();
      if (same(source.body, candidate.body) && (!source.subject || same(source.subject, candidate.subject ?? ""))) {
        result = candidate;
      }
    }
    await logAiAction(db, {
      workshopId,
      conversationId: null,
      channel: "system",
      action: "translate_template",
      status: result ? "executed" : "rejected",
      input: { language, sourceHash: hash },
      output: result ? { chars: result.body.length } : { reason: "placeholder_mismatch_or_no_output" },
    });
  } catch (err) {
    console.error("[notifications] translation failed", err);
    return null;
  }

  if (result) {
    await db
      .insert(notificationTranslations)
      .values({ workshopId, sourceHash: hash, language, subject: result.subject, body: result.body, model: model.name })
      .onConflictDoNothing();
  }
  return result;
}
