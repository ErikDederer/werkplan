import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { aiConversations, workshops } from "@/lib/db/schema";
import { SUPPORTED_LANGUAGES } from "@/lib/domain/workshop-settings";
import { ApiError } from "@/lib/public-api/auth";
import { createPublicBooking } from "@/lib/public-api/booking";
import { getPublicWorkshopInfo, type PublicService } from "@/lib/public-api/workshop-info";
import { loadSchedulingContext, loadServices } from "@/lib/scheduling/context";
import { findFreeSlots } from "@/lib/scheduling/engine";
import { computeRequirements } from "@/lib/scheduling/requirements";
import { addDays, utcToZoned } from "@/lib/scheduling/time";
import { logAiAction } from "./audit";
import { filterTimeOfDay, priceRangeText, scoreServices, slotLabelDe } from "./tool-helpers";
import type { ToolName } from "./tool-definitions";

/** Structured hints the chat widget renders next to the reply (slot chips, booking card). */
export type TurnUi = {
  slots?: { date: string; time: string; startsAt: string; label: string }[];
  booking?: { status: "booked" | "requested"; date: string; time: string; services: string[] };
  handoff?: { urgency: "normal" | "urgent" };
};

export type ToolOutcome = {
  /** JSON-serializable result handed back to the model. */
  result: unknown;
  isError?: boolean;
  ui?: TurnUi;
  /** The customer's language as reported by the model with a booking/handoff. */
  language?: string;
  status?: "booked" | "handoff";
};

export interface ToolExecutor {
  execute(name: string, input: unknown): Promise<ToolOutcome>;
}

const isoDate = z.iso.date();
const languageSchema = z.enum(SUPPORTED_LANGUAGES);

const schemas = {
  search_services: z.object({
    query: z.string().max(200).nullable(),
    category: z.string().nullable(),
  }),
  get_workshop_info: z.object({
    topic: z.enum(["all", "opening_hours", "address_contact", "faq", "prices", "closures", "cancellation_policy"]),
  }),
  get_free_slots: z.object({
    service_ids: z.array(z.uuid()).min(1).max(3),
    date_from: isoDate.nullable(),
    date_to: isoDate.nullable(),
    time_of_day: z.enum(["any", "morning", "afternoon"]),
  }),
  create_booking: z.object({
    service_ids: z.array(z.uuid()).min(1).max(3),
    starts_at: z.iso.datetime({ offset: true }),
    customer: z.object({
      name: z.string().trim().min(2).max(100),
      phone: z.string().trim().min(6).max(30),
      email: z.email().max(254).nullable(),
    }),
    vehicle: z.object({
      make: z.string().trim().min(1).max(60),
      model: z.string().trim().min(1).max(60),
      year: z.number().int().min(1950).max(2100).nullable(),
      license_plate: z.string().trim().min(4).max(12),
      mileage_km: z.number().int().min(0).max(999_999).nullable(),
    }),
    notes_de: z.string().trim().max(800),
    summary_de: z.string().trim().max(1200),
    customer_language: languageSchema,
    reminder_opt_in: z.boolean(),
    customer_confirmed: z.boolean(),
  }),
  handoff_to_human: z.object({
    reason_de: z.string().trim().min(3).max(300),
    summary_de: z.string().trim().max(1200),
    customer_language: languageSchema,
    contact: z.object({
      name: z.string().trim().max(100).nullable(),
      phone: z.string().trim().max(30).nullable(),
      email: z.string().trim().max(254).nullable(),
    }),
    urgency: z.enum(["normal", "urgent"]),
  }),
} satisfies Record<ToolName, z.ZodType>;

function compactService(s: PublicService) {
  return {
    id: s.id,
    name_de: s.nameDe,
    name_en: s.nameEn,
    category: s.category,
    description_de: s.descriptionDe,
    duration_minutes: s.durationMinutes,
    price: priceRangeText(s.priceMinCents, s.priceMaxCents),
  };
}

/**
 * Executes the assistant's tool calls against the real scheduling and
 * booking services, scoped to one workshop and one conversation. Every
 * call is validated, audited (with PII masked) and failure-tolerant: an
 * error goes back to the model as an is_error result, never as a crash.
 */
export function createToolExecutor(ctx: {
  db: Db;
  workshop: typeof workshops.$inferSelect;
  conversationId: string;
  now?: Date;
  /** Phone calls book with source 'phone' and audit as channel 'phone'. */
  channel?: "chat" | "phone";
}): ToolExecutor {
  const { db, workshop, conversationId } = ctx;
  const channel = ctx.channel ?? "chat";
  const now = () => ctx.now ?? new Date();
  const audit = (action: string, status: "executed" | "failed" | "rejected", input: unknown, output?: unknown) =>
    logAiAction(db, { workshopId: workshop.id, conversationId, channel, action, status, input, output });

  async function run(name: ToolName, input: unknown): Promise<ToolOutcome> {
    switch (name) {
      case "search_services": {
        const q = schemas.search_services.parse(input);
        const info = await getPublicWorkshopInfo(db, workshop);
        let services = info.services;
        if (q.category) services = services.filter((s) => s.category === q.category);
        const matches = scoreServices(services, q.query ?? "");
        const list = matches.length ? matches : services;
        return {
          result: {
            note: matches.length || !q.query ? undefined : "Kein direkter Treffer — vollständiger Katalog.",
            services: list.slice(0, 12).map(compactService),
          },
        };
      }

      case "get_workshop_info": {
        const { topic } = schemas.get_workshop_info.parse(input);
        const info = await getPublicWorkshopInfo(db, workshop);
        const pick = {
          opening_hours: { opening_hours: info.openingHours, timezone: info.timezone },
          address_contact: { name: info.name, address: info.address, phone: info.phone, email: info.email },
          faq: { faq: info.faq },
          prices: { services: info.services.map(compactService) },
          closures: { upcoming_closures: info.upcomingClosures },
          cancellation_policy: { cancellation_policy: info.cancellationPolicy },
        } as const;
        return { result: topic === "all" ? { ...pick.address_contact, ...pick.opening_hours, ...pick.faq, ...pick.closures, ...pick.cancellation_policy } : pick[topic] };
      }

      case "get_free_slots": {
        const q = schemas.get_free_slots.parse(input);
        const catalog = await loadServices(db, workshop.id, { ids: q.service_ids });
        if (catalog.length !== q.service_ids.length) {
          return { isError: true, result: { error: "Unbekannte Leistungs-ID. Bitte zuerst search_services verwenden." } };
        }
        const today = utcToZoned(now(), workshop.timezone).date;
        const from = q.date_from && q.date_from > today ? q.date_from : today;
        const to = q.date_to && q.date_to >= from ? q.date_to : addDays(from, 14);
        const req = computeRequirements(catalog);
        const schedule = await loadSchedulingContext(db, workshop.id, from, to);
        const all = findFreeSlots(schedule, req, { from, to, now: now() });
        const slots = filterTimeOfDay(all, q.time_of_day)
          // Spread suggestions over several days instead of one full morning.
          .filter((s, i, arr) => arr.findIndex((o) => o.date === s.date) + 3 > i)
          .slice(0, 8)
          .map((s) => ({ starts_at: s.startsAt.toISOString(), date: s.date, time: s.time, label_de: slotLabelDe(s.date, s.time) }));
        return {
          result: { duration_minutes: req.durationMinutes, slots, note: slots.length ? undefined : "Keine freien Termine in diesem Zeitraum." },
          ui: {
            slots: slots.map((s) => ({ date: s.date, time: s.time, startsAt: s.starts_at, label: s.label_de })),
          },
        };
      }

      case "create_booking": {
        const b = schemas.create_booking.parse(input);
        if (!b.customer_confirmed) {
          await audit("create_booking", "rejected", input, { reason: "not_confirmed" });
          return { isError: true, result: { error: "Der Kunde hat noch nicht bestätigt. Bitte Zusammenfassung zeigen und Bestätigung einholen." } };
        }
        try {
          const booked = await createPublicBooking(db, workshop, {
            serviceIds: b.service_ids,
            startsAt: new Date(b.starts_at).toISOString(),
            customer: { name: b.customer.name, phone: b.customer.phone, email: b.customer.email },
            vehicle: {
              make: b.vehicle.make,
              model: b.vehicle.model,
              licensePlate: b.vehicle.license_plate.toUpperCase(),
              mileageKm: b.vehicle.mileage_km,
              hsn: null,
              tsn: null,
            },
            notes: `${channel === "phone" ? "[KI-Telefon]" : "[KI-Chat]"} ${b.notes_de}`,
            preferredLanguage: b.customer_language,
            consents: {
              reminders: b.reminder_opt_in ? ["sms", ...(b.customer.email ? (["email"] as const) : [])] : [],
              marketing: [],
            },
            source: channel === "phone" ? "phone" : "ai_chat",
          }, now());

          await db
            .update(aiConversations)
            .set({
              status: "booked",
              language: b.customer_language,
              customerName: b.customer.name,
              customerPhone: b.customer.phone,
              customerEmail: b.customer.email,
              summaryDe: b.summary_de,
              jobId: booked.internal?.jobId ?? null,
              customerId: booked.internal?.customerId ?? null,
              bookingRequestId: booked.requestId,
            })
            .where(eq(aiConversations.id, conversationId));
          await audit("create_booking", "executed", input, { status: booked.status, date: booked.date, time: booked.time });

          return {
            result: {
              status: booked.status, date: booked.date, time: booked.time, label_de: slotLabelDe(booked.date, booked.time),
              services: booked.services.map((s) => s.nameDe),
              deposit: booked.deposit
                ? { amount_eur: booked.deposit.amountCents / 100, note_de: "Anzahlung nötig – der Zahlungslink kommt per E-Mail/SMS. Bei Absage innerhalb der kostenfreien Frist wird sie erstattet." }
                : undefined,
            },
            ui: { booking: { status: booked.status, date: booked.date, time: booked.time, services: booked.services.map((s) => s.nameDe) } },
            language: b.customer_language,
            status: "booked",
          };
        } catch (err) {
          if (err instanceof ApiError && err.code === "slot_unavailable") {
            const alternatives = ((err.details as { alternatives?: { date: string; time: string; startsAt: string }[] })?.alternatives ?? []);
            await audit("create_booking", "failed", input, { reason: "slot_unavailable" });
            return {
              isError: true,
              result: {
                error: "Der Termin ist inzwischen vergeben.",
                alternatives: alternatives.map((a) => ({ starts_at: a.startsAt, date: a.date, time: a.time, label_de: slotLabelDe(a.date, a.time) })),
              },
              ui: { slots: alternatives.map((a) => ({ ...a, label: slotLabelDe(a.date, a.time) })) },
            };
          }
          throw err;
        }
      }

      case "handoff_to_human": {
        const h = schemas.handoff_to_human.parse(input);
        if (!h.contact.phone && !h.contact.email) {
          await audit("handoff_to_human", "rejected", input, { reason: "no_contact" });
          return { isError: true, result: { error: "Für einen Rückruf brauchen wir Telefonnummer oder E-Mail-Adresse. Bitte beim Kunden erfragen." } };
        }
        await db
          .update(aiConversations)
          .set({
            status: "handoff",
            language: h.customer_language,
            customerName: h.contact.name,
            customerPhone: h.contact.phone,
            customerEmail: h.contact.email,
            summaryDe: h.summary_de,
            handoffReasonDe: h.reason_de,
            handoffUrgency: h.urgency,
          })
          .where(eq(aiConversations.id, conversationId));
        await audit("handoff_to_human", "executed", input, { urgency: h.urgency });
        return {
          result: { status: "forwarded", message_de: "Das Werkstatt-Team meldet sich während der Öffnungszeiten." },
          ui: { handoff: { urgency: h.urgency } },
          language: h.customer_language,
          status: "handoff",
        };
      }
    }
  }

  return {
    async execute(name, input) {
      if (!(name in schemas)) {
        return { isError: true, result: { error: `Unbekanntes Werkzeug: ${name}` } };
      }
      try {
        return await run(name as ToolName, input);
      } catch (err) {
        if (err instanceof z.ZodError) {
          await audit(name, "rejected", input, { reason: "invalid_input", issues: err.issues.map((i) => i.path.join(".")) });
          return { isError: true, result: { error: "Ungültige Eingabe", fields: err.issues.map((i) => i.path.join(".")) } };
        }
        console.error(`[ai-tool:${name}]`, err);
        await audit(name, "failed", input, { reason: "internal_error" });
        return { isError: true, result: { error: "Interner Fehler. Bitte erneut versuchen oder an das Team übergeben." } };
      }
    },
  };
}
