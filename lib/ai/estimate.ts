import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import type { Db } from "@/lib/db/client";
import type { EstimateItem } from "@/lib/db/schema";
import { logAiAction } from "./audit";
import { createChatModel, type ChatModel } from "./model";
import { priceRangeText } from "./tool-helpers";

/**
 * Kostenvoranschlag draft: problem description + car + catalog → catalog
 * positions. Prices and durations always come from the catalog (upper end
 * of the range – a quote shouldn't be undercut later); the model only
 * chooses services, quantities and a short German reason. The Meister
 * edits everything before the document goes out.
 */

const TOOL: Anthropic.Beta.BetaTool = {
  name: "submit_estimate",
  description: "Return the proposed estimate positions.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["items", "notes_de"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["service_id", "quantity", "description_de"],
          properties: {
            service_id: { type: "string", description: "id from the catalog" },
            quantity: { type: "integer", description: "usually 1; e.g. 2 for both axles" },
            description_de: { type: "string", description: "German line text, may refine the catalog name (e.g. 'Vorderachse')." },
          },
        },
      },
      notes_de: { type: "string", description: "German remarks for the customer: assumptions, what is only known after diagnosis. Empty if none." },
    },
  },
};

export type CatalogService = {
  id: string;
  nameDe: string;
  category: string;
  durationMinutes: number;
  priceMinCents: number;
  priceMaxCents: number | null;
};

export async function draftEstimate(
  db: Db,
  input: {
    workshopId: string;
    problem: string;
    vehicle: { make: string; model: string; year: number | null; mileageKm: number | null } | null;
    catalog: CatalogService[];
  },
  model: ChatModel = createChatModel()
): Promise<{ items: EstimateItem[]; notes: string } | null> {
  if (model.name === "offline") return null;
  const v = input.vehicle;
  const response = await model.respond({
    system: `You prepare draft cost estimates (Kostenvoranschlag) for a German car repair workshop.
Pick the catalog services that the described problem most likely needs. Prefer a diagnosis service when the cause is unclear instead of guessing repairs. Do not add services "just in case". Only use ids from the catalog. Prices are added by the system. Answer only through the submit_estimate tool.`,
    tools: [TOOL],
    messages: [
      {
        role: "user",
        content: `Vehicle: ${v ? `${v.make} ${v.model}${v.year ? ` (${v.year})` : ""}${v.mileageKm ? `, ${v.mileageKm} km` : ""}` : "unknown"}
Problem description:
"""
${input.problem.slice(0, 3000)}
"""

Catalog (id | name | category | duration | price):
${input.catalog.map((s) => `- ${s.id} | ${s.nameDe} | ${s.category} | ${s.durationMinutes} min | ${priceRangeText(s.priceMinCents, s.priceMaxCents)}`).join("\n")}`,
      },
    ],
  });
  const call = response.content.find(
    (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use" && b.name === TOOL.name
  );
  const raw = call?.input as { items?: { service_id: string; quantity: number; description_de: string }[]; notes_de?: string } | undefined;
  const byId = new Map(input.catalog.map((s) => [s.id, s]));
  const rejected = (raw?.items ?? []).filter((i) => !byId.has(i.service_id)).length;
  const items: EstimateItem[] = (raw?.items ?? [])
    .filter((i) => byId.has(i.service_id))
    .slice(0, 12)
    .map((i) => {
      const s = byId.get(i.service_id)!;
      return {
        kind: "service",
        serviceId: s.id,
        description: (i.description_de || s.nameDe).slice(0, 200),
        quantity: Math.min(4, Math.max(1, Math.round(i.quantity || 1))),
        unitPriceCents: s.priceMaxCents ?? s.priceMinCents,
        durationMinutes: s.durationMinutes,
      };
    });
  await logAiAction(db, {
    workshopId: input.workshopId,
    conversationId: null,
    channel: "werkplan",
    action: "draft_estimate",
    status: items.length ? "proposed" : "rejected",
    input: { problemChars: input.problem.length },
    output: { serviceIds: items.map((i) => i.serviceId), rejectedUnknownIds: rejected },
  });
  return items.length ? { items, notes: (raw?.notes_de ?? "").slice(0, 2000) } : null;
}
