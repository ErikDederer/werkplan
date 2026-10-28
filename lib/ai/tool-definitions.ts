import type Anthropic from "@anthropic-ai/sdk";
import { SUPPORTED_LANGUAGES } from "@/lib/domain/workshop-settings";

/**
 * Tools the booking assistant may call. Schemas are strict (every property
 * required, nullable where optional) so inputs always parse; the server
 * still re-validates every call with zod (lib/ai/tools.ts) and never trusts
 * a value it can check itself (catalog ids, free slots, prices).
 *
 * Kept in a fixed order and free of per-request data so the tool block is a
 * stable, cacheable prefix.
 */

const nullableString = { type: ["string", "null"] } as const;

export const TOOL_DEFINITIONS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_services",
    description:
      "Search the workshop's service catalog. The catalog is the only source of services, durations and prices — never offer anything that is not returned here. Pass German keywords that describe the customer's request or symptom (translate first if the customer writes in another language), e.g. 'Bremsen quietschen', 'Klimaanlage kühlt nicht', 'Winterreifen', 'TÜV'. Use null to list the whole catalog.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["query", "category"],
      properties: {
        query: { ...nullableString, description: "German keywords, or null for all services." },
        // A nullable enum must be an anyOf: the API rejects enum combined
        // with a type array.
        category: {
          anyOf: [
            { type: "string", enum: ["wartung", "reifen", "bremsen", "pruefung", "klima", "diagnose", "motor", "fahrwerk", "elektrik", "karosserie"] },
            { type: "null" },
          ],
          description: "Optional category filter.",
        },
      },
    },
  },
  {
    name: "get_workshop_info",
    description:
      "Facts about the workshop for answering questions: opening hours, address, phone, e-mail, upcoming closures, FAQ (HU/TÜV, tyre storage, courtesy car, payment, parking), cancellation policy, and the price list. Answer such questions only from this data.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["topic"],
      properties: {
        topic: {
          type: "string",
          enum: ["all", "opening_hours", "address_contact", "faq", "prices", "closures", "cancellation_policy"],
        },
      },
    },
  },
  {
    name: "get_free_slots",
    description:
      "Free appointment start times for one or more catalog services, computed from opening hours, mechanics' shifts and qualifications, absences, bays and existing bookings. Only ever offer times returned by this tool. Dates are workshop-local (Europe/Berlin).",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["service_ids", "date_from", "date_to", "time_of_day"],
      properties: {
        service_ids: {
          type: "array",
          items: { type: "string" },
          description: "Catalog service ids from search_services (1–3).",
        },
        date_from: { ...nullableString, description: "YYYY-MM-DD, or null for today." },
        date_to: { ...nullableString, description: "YYYY-MM-DD, or null for two weeks after date_from." },
        time_of_day: {
          type: "string",
          enum: ["any", "morning", "afternoon"],
          description: "morning = before 12:00, afternoon = from 12:00.",
        },
      },
    },
  },
  {
    name: "create_booking",
    description:
      "Book a free slot. Call ONLY after the customer has seen a summary (service, date and time, vehicle, name, phone) and explicitly confirmed it. starts_at must be a value returned by get_free_slots. If the slot was taken meanwhile, the result contains alternatives to offer.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: [
        "service_ids", "starts_at", "customer", "vehicle", "notes_de",
        "summary_de", "customer_language", "reminder_opt_in", "customer_confirmed",
      ],
      properties: {
        service_ids: { type: "array", items: { type: "string" } },
        starts_at: { type: "string", description: "ISO timestamp exactly as returned by get_free_slots." },
        customer: {
          type: "object",
          additionalProperties: false,
          required: ["name", "phone", "email"],
          properties: {
            name: { type: "string" },
            phone: { type: "string" },
            email: nullableString,
          },
        },
        vehicle: {
          type: "object",
          additionalProperties: false,
          required: ["make", "model", "year", "license_plate", "mileage_km"],
          properties: {
            make: { type: "string" },
            model: { type: "string" },
            year: { type: ["integer", "null"] },
            license_plate: { type: "string" },
            mileage_km: { type: ["integer", "null"] },
          },
        },
        notes_de: {
          type: "string",
          description: "Note for the mechanics IN GERMAN: the customer's problem/symptoms in a few factual sentences. No diagnosis.",
        },
        summary_de: {
          type: "string",
          description: "Summary of the whole conversation IN GERMAN for the workshop staff (2–4 sentences).",
        },
        customer_language: {
          type: "string",
          enum: [...SUPPORTED_LANGUAGES],
          description: "ISO 639-1 code of the language the customer writes in; all follow-up messages will use it.",
        },
        reminder_opt_in: {
          type: "boolean",
          description: "True only if the customer agreed to a booking confirmation and reminder by SMS/e-mail.",
        },
        customer_confirmed: {
          type: "boolean",
          description: "Must be true: the customer explicitly confirmed the summarized booking.",
        },
      },
    },
  },
  {
    name: "handoff_to_human",
    description:
      "Hand the conversation to the workshop team, who will call or e-mail the customer back. Use when you are unsure, the request is outside the catalog, the customer wants a binding diagnosis or price, raises a complaint, warranty, accident or insurance case, asks for a person, or a booking failed twice. Requires a phone number or e-mail.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["reason_de", "summary_de", "customer_language", "contact", "urgency"],
      properties: {
        reason_de: { type: "string", description: "Why a person is needed, IN GERMAN (one sentence)." },
        summary_de: { type: "string", description: "Conversation summary IN GERMAN with the customer's concern and vehicle." },
        customer_language: { type: "string", enum: [...SUPPORTED_LANGUAGES] },
        contact: {
          type: "object",
          additionalProperties: false,
          required: ["name", "phone", "email"],
          properties: { name: nullableString, phone: nullableString, email: nullableString },
        },
        urgency: {
          type: "string",
          enum: ["normal", "urgent"],
          description: "urgent = possible safety issue (brakes, steering, smoke, warning lights) or stranded customer.",
        },
      },
    },
  },
];

export type ToolName =
  | "search_services"
  | "get_workshop_info"
  | "get_free_slots"
  | "create_booking"
  | "handoff_to_human";
