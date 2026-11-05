import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { and, eq, gt, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { jobServices, jobs, notifications, phoneCalls, services, workshops, type CallOutcome } from "@/lib/db/schema";
import { SUPPORTED_LANGUAGES } from "@/lib/domain/workshop-settings";
import { normalizePhone } from "@/lib/domain/contact";
import { logAiAction } from "@/lib/ai/audit";
import { TOOL_DEFINITIONS } from "@/lib/ai/tool-definitions";
import { slotLabelDe } from "@/lib/ai/tool-helpers";
import { createToolExecutor, type ToolExecutor, type ToolOutcome } from "@/lib/ai/tools";
import { bookingUrl } from "@/lib/notifications/render";
import { JobNotMovableError, moveAppointment, SlotUnavailableError } from "@/lib/scheduling/booking";
import { utcToZoned } from "@/lib/scheduling/time";

/**
 * Phone agent tools: the chat's five tools (same executor, same booking
 * service, decision 13) plus what only makes sense on a call. Existing
 * bookings are only revealed to the number they were booked with, and
 * only after the caller names the licence plate.
 */

const str = { type: "string" } as const;

export const PHONE_TOOLS: Anthropic.Beta.BetaTool[] = [
  ...TOOL_DEFINITIONS,
  {
    name: "find_booking",
    description: "Find the caller's upcoming appointments by licence plate. Only bookings made with the caller's phone number are found.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["license_plate"], properties: { license_plate: str } },
  },
  {
    name: "reschedule_booking",
    description: "Move a booking returned by find_booking to a new start time returned by get_free_slots, after the caller clearly agreed.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["booking_id", "starts_at", "customer_confirmed"],
      properties: { booking_id: str, starts_at: str, customer_confirmed: { type: "boolean" } },
    },
  },
  {
    name: "transfer_call",
    description: "Forward the call to a person at the workshop.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["reason_de"], properties: { reason_de: str } },
  },
  {
    name: "send_chat_link",
    description: "Send the caller an SMS with a link to the written chat in their language (voice fallback). Only if they agreed.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["customer_language"],
      properties: { customer_language: { type: "string", enum: [...SUPPORTED_LANGUAGES] } },
    },
  },
  {
    name: "end_call",
    description: "End the call after saying goodbye.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["summary_de", "outcome"],
      properties: {
        summary_de: { ...str, description: "German summary for the workshop: who, what, result." },
        outcome: { type: "string", enum: ["booked", "rescheduled", "message", "info", "chat_link"] },
      },
    },
  },
];

/** What the tools decided for the call itself (read by the call flow after the turn). */
export type CallState = {
  end: boolean;
  transfer: boolean;
  outcome: CallOutcome | null;
  summaryDe: string | null;
  verifiedJobIds: string[];
};

const plateKey = (p: string) => p.toUpperCase().replace(/[^A-Z0-9ÄÖÜ]/g, "");

export function createPhoneExecutor(ctx: {
  db: Db;
  workshop: typeof workshops.$inferSelect;
  conversationId: string;
  callId: string;
  callerNumber: string | null;
  transferAvailable: boolean;
  state: CallState;
  now?: Date;
}): ToolExecutor {
  const { db, workshop, conversationId, state } = ctx;
  const base = createToolExecutor({ db, workshop, conversationId, now: ctx.now, channel: "phone" });
  const now = () => ctx.now ?? new Date();
  const audit = (action: string, status: "executed" | "failed" | "rejected", input: unknown, output?: unknown) =>
    logAiAction(db, { workshopId: workshop.id, conversationId, channel: "phone", action, status, input, output });

  async function run(name: string, input: unknown): Promise<ToolOutcome> {
    switch (name) {
      case "find_booking": {
        const { license_plate } = z.object({ license_plate: z.string().min(2).max(15) }).parse(input);
        if (!ctx.callerNumber) {
          return { isError: true, result: { error: "Rufnummer unterdrückt – Termine können am Telefon nicht gesucht werden. Nachricht an das Team anbieten." } };
        }
        const caller = normalizePhone(ctx.callerNumber).replace(/[^0-9+]/g, "");
        const rows = await db
          .select({ id: jobs.id, startsAt: jobs.startsAt, plate: jobs.licensePlate, phone: jobs.customerPhone, label: jobs.serviceLabel })
          .from(jobs)
          .where(
            and(
              eq(jobs.workshopId, workshop.id),
              gt(jobs.startsAt, now()),
              notInArray(jobs.status, ["storniert", "fertig", "abgeholt"])
            )
          );
        const found = rows.filter(
          (r) => plateKey(r.plate) === plateKey(license_plate) && normalizePhone(r.phone).replace(/[^0-9+]/g, "") === caller
        );
        await audit("find_booking", "executed", { license_plate }, { found: found.length });
        if (found.length === 0) {
          return { result: { bookings: [], note: "Kein Termin zu diesem Kennzeichen unter dieser Rufnummer. Nachricht an das Team anbieten." } };
        }
        const svc = await db
          .select({ jobId: jobServices.jobId, id: services.id, name: services.nameDe })
          .from(jobServices)
          .innerJoin(services, eq(services.id, jobServices.serviceId))
          .where(inArray(jobServices.jobId, found.map((f) => f.id)));
        state.verifiedJobIds = [...new Set([...state.verifiedJobIds, ...found.map((f) => f.id)])];
        await db.update(phoneCalls).set({ verifiedJobIds: state.verifiedJobIds }).where(eq(phoneCalls.id, ctx.callId));
        return {
          result: {
            bookings: found.map((f) => {
              const local = utcToZoned(f.startsAt, workshop.timezone);
              const s = svc.filter((x) => x.jobId === f.id);
              return {
                booking_id: f.id,
                label_de: slotLabelDe(local.date, local.time),
                service_ids: s.map((x) => x.id),
                services: s.length ? s.map((x) => x.name) : [f.label],
              };
            }),
          },
        };
      }

      case "reschedule_booking": {
        const r = z.object({ booking_id: z.uuid(), starts_at: z.iso.datetime({ offset: true }), customer_confirmed: z.boolean() }).parse(input);
        if (!state.verifiedJobIds.includes(r.booking_id)) {
          await audit("reschedule_booking", "rejected", input, { reason: "not_verified" });
          return { isError: true, result: { error: "Termin erst mit find_booking über Kennzeichen finden." } };
        }
        if (!r.customer_confirmed) return { isError: true, result: { error: "Bitte erst die neue Zeit bestätigen lassen." } };
        try {
          const moved = await moveAppointment(db, { workshopId: workshop.id, jobId: r.booking_id, startsAt: new Date(r.starts_at), actor: "public" }, now());
          state.outcome = "rescheduled";
          await audit("reschedule_booking", "executed", input, { date: moved.date, time: moved.time });
          return { result: { status: "moved", label_de: slotLabelDe(moved.date, moved.time), sms: "Der Kunde bekommt eine Bestätigung per SMS/E-Mail, sofern eingewilligt." } };
        } catch (err) {
          if (err instanceof SlotUnavailableError) return { isError: true, result: { error: "Diese Zeit ist inzwischen vergeben. Bitte neue Zeiten holen." } };
          if (err instanceof JobNotMovableError) return { isError: true, result: { error: "Dieser Termin kann nicht mehr verschoben werden. Nachricht an das Team anbieten." } };
          throw err;
        }
      }

      case "transfer_call": {
        const { reason_de } = z.object({ reason_de: z.string().max(300) }).parse(input);
        if (!ctx.transferAvailable) {
          return { isError: true, result: { error: "Weiterleiten ist gerade nicht möglich. Nachricht mit handoff_to_human aufnehmen." } };
        }
        state.transfer = true;
        state.outcome = "transferred";
        state.summaryDe ??= `Weitergeleitet: ${reason_de}`;
        await audit("transfer_call", "executed", input);
        return { result: { status: "transferring", say_now: "Kurz ankündigen, dass Sie verbinden." } };
      }

      case "send_chat_link": {
        const { customer_language } = z.object({ customer_language: z.enum(SUPPORTED_LANGUAGES) }).parse(input);
        if (!ctx.callerNumber) return { isError: true, result: { error: "Keine Rufnummer – SMS nicht möglich." } };
        const chatUrl = `${bookingUrl(workshop).replace(/\/termin$/, "")}/?chat=1&lang=${customer_language}`;
        await db
          .insert(notifications)
          .values({
            workshopId: workshop.id,
            event: "phone_chat_link",
            dedupeKey: `chatlink:${ctx.callId}`,
            payload: { phone: ctx.callerNumber, language: customer_language, chatUrl },
          })
          .onConflictDoNothing();
        state.outcome = "chat_link";
        await audit("send_chat_link", "executed", { customer_language });
        return { result: { status: "sms_queued" }, language: customer_language };
      }

      case "end_call": {
        const e = z
          .object({ summary_de: z.string().max(1500), outcome: z.enum(["booked", "rescheduled", "message", "info", "chat_link"]) })
          .parse(input);
        state.end = true;
        state.summaryDe = e.summary_de;
        state.outcome ??= e.outcome;
        return { result: { status: "ending" } };
      }

      default: {
        const outcome = await base.execute(name, input);
        if (outcome.status === "booked") state.outcome = "booked";
        if (outcome.status === "handoff") state.outcome ??= "message";
        return outcome;
      }
    }
  }

  return {
    async execute(name, input) {
      try {
        return await run(name, input);
      } catch (err) {
        if (err instanceof z.ZodError) {
          return { isError: true, result: { error: "Ungültige Eingabe", fields: err.issues.map((i) => i.path.join(".")) } };
        }
        console.error(`[phone-tool:${name}]`, err);
        await audit(name, "failed", input, { reason: "internal_error" });
        return { isError: true, result: { error: "Interner Fehler. Nachricht an das Team anbieten." } };
      }
    },
  };
}
