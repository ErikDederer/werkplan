import { z } from "zod";

const channelSchema = z.enum(["email", "sms", "whatsapp"]);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const mmdd = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

const eventSettingSchema = z.object({
  enabled: z.boolean().default(true),
  /** Preference order; the first channel the customer can be reached on wins. */
  channels: z.array(channelSchema).min(1).max(3),
});

/** Transactional messages (phase 3). Defaults apply per key when absent. */
export const notificationSettingsSchema = z.object({
  /** 'mock' never contacts a provider (demo workshops); 'live' uses configured providers. */
  deliveryMode: z.enum(["mock", "live"]).default("live"),
  quietHours: z.object({ start: hhmm, end: hhmm }).default({ start: "20:00", end: "08:00" }),
  events: z
    .object({
      booking_confirmation: eventSettingSchema.default({ enabled: true, channels: ["email", "sms"] }),
      booking_rescheduled: eventSettingSchema.default({ enabled: true, channels: ["email", "sms"] }),
      booking_cancelled: eventSettingSchema.default({ enabled: true, channels: ["email", "sms"] }),
      reminder: eventSettingSchema.default({ enabled: true, channels: ["sms", "whatsapp", "email"] }),
      vehicle_received: eventSettingSchema.default({ enabled: true, channels: ["sms", "whatsapp", "email"] }),
      ready_for_pickup: eventSettingSchema.default({ enabled: true, channels: ["sms", "whatsapp", "email"] }),
      review_request: eventSettingSchema.default({ enabled: true, channels: ["email", "sms"] }),
      approval_request: eventSettingSchema.default({ enabled: true, channels: ["sms", "whatsapp", "email"] }),
      phone_chat_link: eventSettingSchema.default({ enabled: true, channels: ["sms"] }),
      deposit_request: eventSettingSchema.default({ enabled: true, channels: ["email", "sms"] }),
      weekly_digest: eventSettingSchema.default({ enabled: true, channels: ["email"] }),
      calendar_export: eventSettingSchema.default({ enabled: true, channels: ["email"] }),
    })
    .default({
      booking_confirmation: { enabled: true, channels: ["email", "sms"] },
      booking_rescheduled: { enabled: true, channels: ["email", "sms"] },
      booking_cancelled: { enabled: true, channels: ["email", "sms"] },
      reminder: { enabled: true, channels: ["sms", "whatsapp", "email"] },
      vehicle_received: { enabled: true, channels: ["sms", "whatsapp", "email"] },
      ready_for_pickup: { enabled: true, channels: ["sms", "whatsapp", "email"] },
      review_request: { enabled: true, channels: ["email", "sms"] },
      approval_request: { enabled: true, channels: ["sms", "whatsapp", "email"] },
      phone_chat_link: { enabled: true, channels: ["sms"] },
      deposit_request: { enabled: true, channels: ["email", "sms"] },
      weekly_digest: { enabled: true, channels: ["email"] },
      calendar_export: { enabled: true, channels: ["email"] },
    }),
});

/** AI phone agent (phase 6). */
export const phoneSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  /**
   * always: the agent takes every call · outside_hours: only outside opening
   * hours (during hours the call goes to transferNumber) · overflow: the phone
   * system forwards only busy/unanswered calls, the agent takes all it gets.
   */
  answerMode: z.enum(["always", "outside_hours", "overflow"]).default("outside_hours"),
  greetingDe: z.string().max(300).default("Hier spricht der digitale Telefonassistent der Werkstatt – ich bin eine KI. Wie kann ich helfen?"),
  greetingEn: z.string().max(300).default("This is the workshop's digital phone assistant – I am an AI. How can I help?"),
  /** E.164; transfers and "outside_hours" go here. Empty → take a message instead. */
  transferNumber: z.string().regex(/^\+?[0-9 ]{6,20}$/).or(z.literal("")).default(""),
  /** Inbound number the provider calls the webhook for (maps call → workshop). */
  number: z.string().regex(/^\+?[0-9 ]{6,20}$/).or(z.literal("")).default(""),
  maxCallMinutes: z.number().int().min(2).max(30).default(10),
});

export type PhoneSettings = z.infer<typeof phoneSettingsSchema>;

export const cancellationPolicySchema = z.object({
  freeCancellationHours: z.number().int().min(0).max(168),
  textDe: z.string().max(600),
  textEn: z.string().max(600),
});

/** Calendar connectors (phase 9): how bookings reach the workshop's own DMS/calendar. */
export const connectorSettingsSchema = z.object({
  ical: z
    .object({
      enabled: z.boolean(),
      /** Random id inside the signed feed URL; a new one revokes old subscriptions. */
      feedId: z.uuid().nullable(),
    })
    .default({ enabled: false, feedId: null }),
  email: z
    .object({ enabled: z.boolean(), address: z.email().or(z.literal("")) })
    .default({ enabled: false, address: "" }),
  dms: z.enum(["none", "pv_manager", "wessels_mueller"]).default("none"),
});

export type ConnectorSettings = z.infer<typeof connectorSettingsSchema>;

/** Deposits (phase 7). Amounts per service are on the service. */
export const depositSettingsSchema = z.object({
  /** 'mock' = simulated checkout (demo), 'live' = Stripe if configured. */
  mode: z.enum(["mock", "live"]).default("live"),
  /** Customers with at least this many no-shows pay a deposit on every online booking. */
  noShowThreshold: z.number().int().min(1).max(10).default(2),
  noShowDepositCents: z.number().int().min(0).max(100_000).default(3000),
  /** Shown to the customer; the booking is not cancelled automatically. */
  payWithinHours: z.number().int().min(1).max(168).default(48),
});

export type DepositSettings = z.infer<typeof depositSettingsSchema>;

/** Revenue campaigns (phase 3, plan feature "campaigns"). */
export const campaignSettingsSchema = z.object({
  hu: z
    .object({
      enabled: z.boolean(),
      /** Message this many days before the HU due date. */
      leadDays: z.number().int().min(7).max(90),
      channels: z.array(channelSchema).min(1).max(3),
    })
    .default({ enabled: false, leadDays: 30, channels: ["email", "sms"] }),
  tyres: z
    .object({
      enabled: z.boolean(),
      /** First day of each season's campaign (MM-DD); runs for windowDays. */
      springStart: mmdd,
      autumnStart: mmdd,
      windowDays: z.number().int().min(1).max(60),
      serviceSlug: z.string().default("reifenwechsel"),
      channels: z.array(channelSchema).min(1).max(3),
    })
    .default({
      enabled: false, springStart: "03-20", autumnStart: "10-05", windowDays: 21,
      serviceSlug: "reifenwechsel", channels: ["email", "sms"],
    }),
  service: z
    .object({
      enabled: z.boolean(),
      intervalMonths: z.number().int().min(6).max(36),
      intervalKm: z.number().int().min(5_000).max(50_000),
      serviceSlug: z.string().default("inspektion"),
      channels: z.array(channelSchema).min(1).max(3),
    })
    .default({
      enabled: false, intervalMonths: 12, intervalKm: 15_000,
      serviceSlug: "inspektion", channels: ["email", "sms"],
    }),
});

export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
export type CampaignSettings = z.infer<typeof campaignSettingsSchema>;

/**
 * Shape of workshops.settings (jsonb). Parsed leniently: unknown keys are
 * dropped and a broken value falls back to defaults instead of breaking
 * the public site or the assistant.
 */
export const workshopSettingsSchema = z.object({
  googleReviewUrl: z.url().optional(),
  cancellationPolicy: cancellationPolicySchema.optional(),
  faq: z
    .array(
      z.object({
        topic: z.string(),
        questionDe: z.string(),
        answerDe: z.string(),
        questionEn: z.string(),
        answerEn: z.string(),
      })
    )
    .default([]),
  notifications: notificationSettingsSchema.default(notificationSettingsSchema.parse({})),
  campaigns: campaignSettingsSchema.default(campaignSettingsSchema.parse({})),
  /** Scanned documents: images are deleted this many days after confirmation (phase 5). */
  documents: z.object({ retentionDays: z.number().int().min(1).max(365) }).default({ retentionDays: 30 }),
  phone: phoneSettingsSchema.default(phoneSettingsSchema.parse({})),
  deposits: depositSettingsSchema.default(depositSettingsSchema.parse({})),
  connectors: connectorSettingsSchema.default(connectorSettingsSchema.parse({})),
});

export type WorkshopSettings = z.infer<typeof workshopSettingsSchema>;

/**
 * Sections are parsed independently, so a broken FAQ doesn't silently
 * switch off notifications (or the other way round).
 */
export function parseWorkshopSettings(raw: unknown): WorkshopSettings {
  const parsed = workshopSettingsSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const section = <T,>(schema: z.ZodType<T>, value: unknown, fallback: T): T => {
    const r = schema.safeParse(value);
    return r.success ? r.data : fallback;
  };
  const base = workshopSettingsSchema.shape;
  return {
    googleReviewUrl: section(base.googleReviewUrl, obj.googleReviewUrl, undefined),
    cancellationPolicy: section(base.cancellationPolicy, obj.cancellationPolicy, undefined),
    faq: section(base.faq, obj.faq, []),
    notifications: section(notificationSettingsSchema, obj.notifications ?? {}, notificationSettingsSchema.parse({})),
    campaigns: section(campaignSettingsSchema, obj.campaigns ?? {}, campaignSettingsSchema.parse({})),
    documents: section(base.documents, obj.documents ?? {}, { retentionDays: 30 }),
    phone: section(phoneSettingsSchema, obj.phone ?? {}, phoneSettingsSchema.parse({})),
    deposits: section(depositSettingsSchema, obj.deposits ?? {}, depositSettingsSchema.parse({})),
    connectors: section(connectorSettingsSchema, obj.connectors ?? {}, connectorSettingsSchema.parse({})),
  };
}

/** Customer languages the platform communicates in (see docs/languages.md). */
export const SUPPORTED_LANGUAGES = [
  "de", "en", "tr", "ru", "uk", "pl", "ar", "ro", "it", "el",
  "hr", "sr", "bs", "bg", "sq", "fa", "ku", "vi", "es", "fr",
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
