import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db/client";
import { LANGUAGE_NAMES } from "@/lib/notifications/translate";
import { logAiAction } from "./audit";
import { hasModelCredentials } from "./config";
import { createChatModel, type ChatModel } from "./model";
import { priceRangeText } from "./tool-helpers";

/**
 * Inspection findings → text the customer understands, in their language,
 * plus a matching catalog item. Data minimization: the model sees the
 * mechanic's note, the car model and the catalog — never the customer's
 * name, phone or plate. The server only accepts a catalog id it knows and
 * takes the price from the catalog, never from the model.
 */

export type CatalogEntry = {
  id: string;
  nameDe: string;
  category: string;
  priceMinCents: number;
  priceMaxCents: number | null;
};

export type FindingTextInput = {
  workshopId: string;
  urgency: "red" | "yellow" | "green";
  note: string;
  vehicle: { make: string; model: string; year: number | null; mileageKm: number | null };
  language: string;
  catalog: CatalogEntry[];
};

export type FindingText = {
  titleDe: string;
  customerText: string;
  customerTextDe: string;
  serviceId: string | null;
};

const FINDING_TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_finding",
  description: "Return the customer explanation for one inspection finding.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["title_de", "customer_text", "customer_text_de", "service_id"],
    properties: {
      title_de: { type: "string", description: "Short German label for staff, max 80 characters, e.g. 'Bremsbeläge vorne verschlissen (2 mm)'." },
      customer_text: { type: "string", description: "2–4 plain sentences for the customer in the target language." },
      customer_text_de: { type: "string", description: "The same explanation in German." },
      service_id: { type: ["string", "null"], description: "id of the catalog service that fixes this, or null if none fits / nothing to do." },
    },
  },
};

const LANG = (code: string) => (code === "de" ? "German" : code === "en" ? "English" : LANGUAGE_NAMES[code] ?? "English");

const URGENCY_DE = { red: "rot – sofort nötig (Sicherheit)", yellow: "gelb – bald nötig", green: "grün – in Ordnung, nur Hinweis" };

function systemPrompt(language: string) {
  return `You help a German car repair workshop explain inspection findings to its customers.
A mechanic wrote a short technical note (often German shop jargon or a speech transcript). Write an honest explanation the customer understands.
Rules:
- customer_text in ${LANG(language)}; customer_text_de in German. Polite form, 2–4 short sentences, no jargon, no exclamation marks.
- Say what was found, why it matters (safety, cost of waiting) and what is recommended. Match the urgency: red = should be done now, yellow = soon, green = fine for now / just information.
- Do not exaggerate, do not invent measurements or damage that is not in the note, no guarantees, no prices in the text (the price is shown separately).
- service_id: pick the one catalog service that covers the recommended work, or null if none fits or nothing needs to be done. Only use ids from the catalog.
- Answer only through the submit_finding tool.`;
}

export async function generateFindingText(
  db: Db,
  input: FindingTextInput,
  model: ChatModel = createChatModel()
): Promise<FindingText | null> {
  if (!hasModelCredentials() && model.name === "offline") return null;
  const catalog = input.catalog
    .map((s) => `- ${s.id} | ${s.nameDe} | ${s.category} | ${priceRangeText(s.priceMinCents, s.priceMaxCents)}`)
    .join("\n");
  const v = input.vehicle;
  const response = await model.respond({
    system: systemPrompt(input.language),
    tools: [FINDING_TOOL],
    messages: [
      {
        role: "user",
        content: `Vehicle: ${v.make} ${v.model}${v.year ? ` (${v.year})` : ""}${v.mileageKm ? `, ${v.mileageKm} km` : ""}
Urgency set by the mechanic: ${URGENCY_DE[input.urgency]}
Mechanic's note:
"""
${input.note.slice(0, 2000)}
"""

Catalog (id | name | category | price):
${catalog}`,
      },
    ],
  });
  const call = response.content.find(
    (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === FINDING_TOOL.name
  );
  const raw = call?.input as { title_de?: string; customer_text?: string; customer_text_de?: string; service_id?: string | null } | undefined;
  const known = new Set(input.catalog.map((s) => s.id));
  const result: FindingText | null =
    raw?.customer_text && raw.customer_text_de && raw.title_de
      ? {
          titleDe: raw.title_de.trim().slice(0, 200),
          customerText: raw.customer_text.trim().slice(0, 2000),
          customerTextDe: raw.customer_text_de.trim().slice(0, 2000),
          serviceId: raw.service_id && known.has(raw.service_id) ? raw.service_id : null,
        }
      : null;
  await logAiAction(db, {
    workshopId: input.workshopId,
    conversationId: null,
    channel: "mobile",
    action: "inspection_text",
    status: result ? "proposed" : "rejected",
    input: { urgency: input.urgency, language: input.language, noteChars: input.note.length },
    output: result
      ? { titleDe: result.titleDe, serviceId: result.serviceId, rejectedServiceId: raw?.service_id && !result.serviceId ? raw.service_id : undefined }
      : { reason: "no_tool_output" },
  });
  return result;
}

const SUMMARY_TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_summary",
  description: "Return the German summary of a mechanic's voice note.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary_de"],
    properties: {
      summary_de: { type: "string", description: "1–3 short German sentences or bullet-like fragments: what was found and what should be done." },
    },
  },
};

/** Voice note → short German job note. Null without model access. */
export async function summarizeVoiceNote(
  db: Db,
  workshopId: string,
  transcript: string,
  model: ChatModel = createChatModel()
): Promise<string | null> {
  if (model.name === "offline") return null;
  const response = await model.respond({
    system:
      "You turn a car mechanic's spoken note (speech transcript, any language) into a short German job note for the workshop. Keep measurements and part names, drop filler words, invent nothing. Answer only through the submit_summary tool.",
    tools: [SUMMARY_TOOL],
    messages: [{ role: "user", content: transcript.slice(0, 4000) }],
  });
  const call = response.content.find(
    (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === SUMMARY_TOOL.name
  );
  const summary = (call?.input as { summary_de?: string } | undefined)?.summary_de?.trim().slice(0, 1000) || null;
  await logAiAction(db, {
    workshopId,
    conversationId: null,
    channel: "mobile",
    action: "voice_note_summary",
    status: summary ? "executed" : "rejected",
    input: { transcriptChars: transcript.length },
    output: summary ? { summaryChars: summary.length } : { reason: "no_tool_output" },
  });
  return summary;
}
