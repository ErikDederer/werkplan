import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db/client";
import type { RegistrationFields } from "@/lib/db/schema";
import { logAiAction } from "./audit";
import { createChatModel, type ChatModel } from "./model";
import { cleanRegistration } from "@/lib/documents/registration";

/**
 * Zulassungsbescheinigung Teil I → structured fields with Claude vision.
 * Only vehicle data is requested (no owner name/address, decision 15);
 * every value is checked server-side and dropped if it doesn't fit the
 * official format. The person confirms or corrects before saving.
 */

const TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_registration",
  description: "Return the vehicle fields read from the registration certificate. Use null for anything not clearly legible.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["is_registration_document", "license_plate", "vin", "hsn", "tsn", "make", "model", "first_registration", "next_hu"],
    properties: {
      is_registration_document: { type: "boolean", description: "true only if the image shows a German Zulassungsbescheinigung Teil I (Fahrzeugschein)." },
      license_plate: { type: ["string", "null"], description: "Field A, e.g. 'BS-AB 123'." },
      vin: { type: ["string", "null"], description: "Field E, 17 characters." },
      hsn: { type: ["string", "null"], description: "Field 2.1, 4 digits." },
      tsn: { type: ["string", "null"], description: "Field 2.2, first 3 characters." },
      make: { type: ["string", "null"], description: "Field D.1, brand as commonly written (e.g. 'Volkswagen', 'Mercedes-Benz')." },
      model: { type: ["string", "null"], description: "Field D.3 commercial name (e.g. 'Golf', 'C-Klasse')." },
      first_registration: { type: ["string", "null"], description: "Field B, ISO date YYYY-MM-DD." },
      next_hu: { type: ["string", "null"], description: "Next HU if printed/stamped, ISO date YYYY-MM-DD (use the first day of the month if only month/year)." },
    },
  },
};

export type ScanResult =
  | { ok: true; fields: RegistrationFields }
  | { ok: false; reason: "offline" | "not_a_registration" | "unreadable" };

export async function extractRegistration(
  db: Db,
  workshopId: string,
  image: { bytes: Uint8Array; type: string },
  model: ChatModel = createChatModel()
): Promise<ScanResult> {
  if (model.name === "offline") return { ok: false, reason: "offline" };
  const mediaType = (["image/jpeg", "image/png", "image/webp"].includes(image.type) ? image.type : "image/jpeg") as
    "image/jpeg" | "image/png" | "image/webp";
  const response = await model.respond({
    system:
      "You read German vehicle registration certificates (Zulassungsbescheinigung Teil I). Extract only the vehicle fields requested; never output owner names or addresses. If a value is not clearly legible, return null instead of guessing. Answer only through the submit_registration tool.",
    tools: [TOOL],
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: mediaType, data: Buffer.from(image.bytes).toString("base64") } },
          { type: "text", text: "Read the vehicle fields from this document." },
        ],
      },
    ],
  });
  const call = response.content.find(
    (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === TOOL.name
  );
  const raw = (call?.input ?? null) as Record<string, unknown> | null;
  let result: ScanResult;
  if (!raw) result = { ok: false, reason: "unreadable" };
  else if (raw.is_registration_document === false) result = { ok: false, reason: "not_a_registration" };
  else {
    const fields = cleanRegistration(raw);
    const found = Object.values(fields).filter(Boolean).length;
    result = found === 0 ? { ok: false, reason: "unreadable" } : { ok: true, fields };
  }
  await logAiAction(db, {
    workshopId,
    conversationId: null,
    channel: "system",
    action: "registration_scan",
    status: result.ok ? "proposed" : "rejected",
    input: { contentType: image.type, bytes: image.bytes.length },
    output: result.ok ? { fieldsFound: Object.entries(result.fields).filter(([, v]) => v).map(([k]) => k) } : { reason: result.reason },
  });
  return result;
}
