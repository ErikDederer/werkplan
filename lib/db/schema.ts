import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  CampaignKind,
  Channel,
  NotificationEvent,
  NotificationStatus,
} from "@/lib/notifications/events";

/** Event-specific data stored with a notification. */
export type NotificationPayload = {
  startsAt?: string;
  previousStartsAt?: string;
  season?: "spring" | "autumn";
  huDate?: string;
  lastServiceDate?: string;
  serviceSlug?: string;
  campaignRunId?: string;
  /** approval_request: open items, counted at send time. */
  findingCount?: number;
  /** Direct messages without a customer record (phone_chat_link): recipient and language. */
  phone?: string;
  language?: string;
  chatUrl?: string;
  /** deposit_request */
  depositId?: string;
  /** Filled in at send time. */
  depositCents?: number;
  /** weekly_digest: recipient (workshop) and digest row. */
  email?: string;
  digestId?: string;
  /** calendar_export */
  change?: "created" | "rescheduled" | "cancelled";
};

/**
 * Typed mirror of the database schema for Drizzle queries. The source of
 * truth is supabase/migrations/ — change the schema there first (applied
 * with `npm run db:push`), then update this file to match. drizzle-kit is
 * not used to generate or run migrations.
 */

export const jobStatusEnum = pgEnum("job_status", [
  "angenommen",
  "wartet_auf_teile",
  "in_arbeit",
  "fertig",
  "abgeholt",
  "storniert",
]);

export const partStatusEnum = pgEnum("part_status", [
  "benoetigt",
  "bestellt",
  "geliefert",
]);

export const workshopPlanEnum = pgEnum("workshop_plan", [
  "site_only",
  "basic",
  "pro",
  "ai",
]);

export const memberRoleEnum = pgEnum("member_role", [
  "owner",
  "meister",
  "mechanic",
]);

export const bayTypeEnum = pgEnum("bay_type", [
  "hebebuehne",
  "reifenmontage",
  "achsvermessung",
  "arbeitsplatz",
]);

// Generated column, never written by the app.
const tstzrange = customType<{ data: string }>({
  dataType: () => "tstzrange",
});

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------------------
// Workshops
// ---------------------------------------------------------------------------

export const workshops = pgTable("workshops", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  legalName: text("legal_name"),
  timezone: text("timezone").notNull().default("Europe/Berlin"),
  phone: text("phone"),
  email: text("email"),
  street: text("street"),
  postalCode: text("postal_code"),
  city: text("city"),
  websiteUrl: text("website_url"),
  plan: workshopPlanEnum("plan").notNull().default("pro"),
  bookingMode: text("booking_mode")
    .$type<"instant" | "request">()
    .notNull()
    .default("instant"),
  slotStepMinutes: integer("slot_step_minutes").notNull().default(30),
  minLeadMinutes: integer("min_lead_minutes").notNull().default(240),
  bookingHorizonDays: integer("booking_horizon_days").notNull().default(28),
  siteApiKeyHash: text("site_api_key_hash").unique(),
  settings: jsonb("settings").notNull().default(sql`'{}'::jsonb`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const workshopFeatures = pgTable(
  "workshop_features",
  {
    workshopId: uuid("workshop_id")
      .notNull()
      .references(() => workshops.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.workshopId, t.feature] })]
);

export const workshopHours = pgTable("workshop_hours", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(), // ISO: 1 = Monday
  openTime: time("open_time").notNull(),
  closeTime: time("close_time").notNull(),
});

export const workshopClosures = pgTable("workshop_closures", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  startsOn: date("starts_on", { mode: "string" }).notNull(),
  endsOn: date("ends_on", { mode: "string" }).notNull(),
  reason: text("reason"),
});

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------

export const mechanics = pgTable("mechanics", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  initials: text("initials").notNull(),
  colorHex: text("color_hex").notNull(),
  skills: text("skills")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  dailyCapacityHours: numeric("daily_capacity_hours", {
    precision: 4,
    scale: 1,
    mode: "number",
  }).notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const workshopMembers = pgTable(
  "workshop_members",
  {
    workshopId: uuid("workshop_id")
      .notNull()
      .references(() => workshops.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: memberRoleEnum("role").notNull(),
    mechanicId: uuid("mechanic_id").references(() => mechanics.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workshopId, t.userId] })]
);

export const mechanicShifts = pgTable("mechanic_shifts", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  mechanicId: uuid("mechanic_id")
    .notNull()
    .references(() => mechanics.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
});

export const mechanicAbsences = pgTable("mechanic_absences", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  mechanicId: uuid("mechanic_id")
    .notNull()
    .references(() => mechanics.id, { onDelete: "cascade" }),
  startsOn: date("starts_on", { mode: "string" }).notNull(),
  endsOn: date("ends_on", { mode: "string" }).notNull(),
  reason: text("reason")
    .$type<"urlaub" | "krank" | "schulung" | "sonstiges">()
    .notNull()
    .default("urlaub"),
  note: text("note"),
});

export const bays = pgTable("bays", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  bayType: bayTypeEnum("bay_type").notNull(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

// ---------------------------------------------------------------------------
// Service catalog
// ---------------------------------------------------------------------------

export const services = pgTable("services", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  nameDe: text("name_de").notNull(),
  nameEn: text("name_en").notNull(),
  descriptionDe: text("description_de"),
  descriptionEn: text("description_en"),
  category: text("category").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  bufferMinutes: integer("buffer_minutes").notNull().default(0),
  priceMinCents: integer("price_min_cents").notNull(),
  priceMaxCents: integer("price_max_cents"),
  requiredBayType: bayTypeEnum("required_bay_type"),
  requiredSkill: text("required_skill"),
  onlineBookable: boolean("online_bookable").notNull().default(true),
  /** Deposit charged at online booking (phase 7), null = none. */
  depositCents: integer("deposit_cents"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Customers, vehicles, consents
// ---------------------------------------------------------------------------

export const customers = pgTable("customers", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  preferredLanguage: text("preferred_language").notNull().default("de"),
  noShowCount: integer("no_show_count").notNull().default(0),
  notes: text("notes"),
  /** Channels unsubscribed via one-click link; override consent. */
  optedOutChannels: text("opted_out_channels")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const vehicles = pgTable("vehicles", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, {
    onDelete: "set null",
  }),
  licensePlate: text("license_plate"),
  vin: text("vin"),
  hsn: text("hsn"),
  tsn: text("tsn"),
  make: text("make").notNull(),
  model: text("model").notNull(),
  modelYear: smallint("model_year"),
  firstRegistration: date("first_registration", { mode: "string" }),
  nextHuDate: date("next_hu_date", { mode: "string" }),
  mileageKm: integer("mileage_km"),
  // Last maintenance (updated when an Inspektion/Ölwechsel job is finished).
  lastServiceDate: date("last_service_date", { mode: "string" }),
  lastServiceKm: integer("last_service_km"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const communicationConsents = pgTable("communication_consents", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id")
    .notNull()
    .references(() => customers.id, { onDelete: "cascade" }),
  channel: text("channel").$type<"email" | "sms" | "whatsapp">().notNull(),
  purpose: text("purpose").$type<"transactional" | "marketing">().notNull(),
  grantedAt: timestamp("granted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  source: text("source")
    .$type<"website" | "ai_chat" | "phone" | "werkplan" | "mobile">()
    .notNull(),
  consentVersion: text("consent_version").notNull(),
});

export const aiAuditLog = pgTable("ai_audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id"),
  channel: text("channel")
    .$type<"chat" | "phone" | "werkplan" | "mobile" | "system">()
    .notNull(),
  action: text("action").notNull(),
  status: text("status")
    .$type<"proposed" | "executed" | "rejected" | "failed">()
    .notNull(),
  model: text("model"),
  input: jsonb("input"),
  output: jsonb("output"),
  actorUserId: uuid("actor_user_id"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export type JobSource = "manual" | "website" | "ai_chat" | "phone" | "mobile";

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, {
    onDelete: "set null",
  }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, {
    onDelete: "set null",
  }),
  bayId: uuid("bay_id").references(() => bays.id, { onDelete: "set null" }),

  // Denormalized snapshot of customer + vehicle at booking time.
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  vehicleMake: text("vehicle_make").notNull(),
  vehicleModel: text("vehicle_model").notNull(),
  licensePlate: text("license_plate").notNull(),
  // KBA-Schlüsselnummer (Fahrzeugschein Feld 2.1/2.2).
  vehicleHsn: text("vehicle_hsn"),
  vehicleTsn: text("vehicle_tsn"),
  mileageKm: integer("mileage_km"),

  // Slug of the (primary) catalog service; full list in job_services.
  serviceType: text("service_type").notNull(),
  serviceLabel: text("service_label").notNull(),

  // starts_at is canonical. date/slot are workshop-local mirrors kept in
  // sync by a trigger; writing date/slot alone also moves the job.
  date: date("date", { mode: "string" }).notNull(),
  slot: text("slot").notNull(), // "HH:MM", workshop-local time
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  // Trigger-maintained (starts_at + duration, + buffer for blocked_until):
  // the placeholder only satisfies the insert type and is always
  // overwritten by private.jobs_sync_schedule().
  endsAt: timestamp("ends_at", { withTimezone: true })
    .notNull()
    .$defaultFn(() => new Date(0)),
  blockedUntil: timestamp("blocked_until", { withTimezone: true })
    .notNull()
    .$defaultFn(() => new Date(0)),
  timeRange: tstzrange("time_range").generatedAlwaysAs(
    sql`tstzrange(starts_at, blocked_until, '[)')`
  ),
  durationMinutes: integer("duration_minutes").notNull(),
  bufferMinutes: integer("buffer_minutes").notNull().default(0),

  status: jobStatusEnum("status").notNull().default("angenommen"),
  mechanicId: uuid("mechanic_id").references(() => mechanics.id, {
    onDelete: "set null",
  }),
  source: text("source").$type<JobSource>().notNull().default("manual"),
  createdByAi: boolean("created_by_ai").notNull().default(false),

  // Vehicle at the workshop (set explicitly or when work starts).
  checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
  // Customer confirmed via the reminder link; reset when the job moves.
  customerConfirmedAt: timestamp("customer_confirmed_at", { withTimezone: true }),
  // Staff marked "nicht erschienen" (status is 'storniert' then).
  noShowAt: timestamp("no_show_at", { withTimezone: true }),

  notes: text("notes"),

  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const jobServices = pgTable(
  "job_services",
  {
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "restrict" }),
    workshopId: uuid("workshop_id")
      .notNull()
      .references(() => workshops.id, { onDelete: "cascade" }),
    durationMinutes: integer("duration_minutes").notNull(),
    priceMinCents: integer("price_min_cents").notNull(),
    priceMaxCents: integer("price_max_cents"),
    position: smallint("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.jobId, t.serviceId] })]
);

export const jobParts = pgTable("job_parts", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: partStatusEnum("status").notNull().default("benoetigt"),
  etaDate: date("eta_date", { mode: "string" }),
  createdAt: createdAt(),
});

/**
 * Requests that need a human decision: website bookings in 'request' mode,
 * phone messages, AI handoffs. In 'instant' mode a website booking creates
 * the job directly and this row is stored with status 'gebucht' + job_id.
 */
export const bookingRequests = pgTable("booking_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").references(() => services.id, {
    onDelete: "set null",
  }),
  customerId: uuid("customer_id").references(() => customers.id, {
    onDelete: "set null",
  }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, {
    onDelete: "set null",
  }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),

  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  preferredLanguage: text("preferred_language").notNull().default("de"),

  vehicleMake: text("vehicle_make").notNull(),
  vehicleModel: text("vehicle_model").notNull(),
  licensePlate: text("license_plate").notNull(),
  vehicleHsn: text("vehicle_hsn"),
  vehicleTsn: text("vehicle_tsn"),
  mileageKm: integer("mileage_km"),

  serviceType: text("service_type").notNull(),
  requestedDate: date("requested_date", { mode: "string" }).notNull(),
  requestedSlot: text("requested_slot").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  durationMinutes: integer("duration_min").notNull(),

  note: text("note"),

  status: text("status").notNull().default("neu"),
  source: text("source").notNull().default("website"),

  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// AI assistant conversations (phase 2)
// ---------------------------------------------------------------------------

export type ConversationStatus = "open" | "booked" | "handoff" | "resolved" | "closed";

export const aiConversations = pgTable("ai_conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  channel: text("channel").$type<"chat" | "phone">().notNull().default("chat"),
  tokenHash: text("token_hash").notNull(),
  status: text("status").$type<ConversationStatus>().notNull().default("open"),
  language: text("language"),
  customerName: text("customer_name"),
  customerPhone: text("customer_phone"),
  customerEmail: text("customer_email"),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  bookingRequestId: uuid("booking_request_id").references(() => bookingRequests.id, {
    onDelete: "set null",
  }),
  summaryDe: text("summary_de"),
  handoffReasonDe: text("handoff_reason_de"),
  handoffUrgency: text("handoff_urgency").$type<"normal" | "urgent">(),
  userMessageCount: integer("user_message_count").notNull().default(0),
  privacyAcceptedAt: timestamp("privacy_accepted_at", { withTimezone: true }).notNull(),
  ipHash: text("ip_hash"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: uuid("resolved_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
});

export const aiMessages = pgTable("ai_messages", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => aiConversations.id, { onDelete: "cascade" }),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  role: text("role").$type<"user" | "assistant">().notNull(),
  // Exact Messages API content blocks, replayed unchanged on the next turn.
  content: jsonb("content").notNull(),
  displayText: text("display_text"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Customer communication (phase 3)
// ---------------------------------------------------------------------------

export const notificationTemplates = pgTable("notification_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  event: text("event").notNull(),
  channel: text("channel").$type<"email" | "sms">().notNull(),
  language: text("language").$type<"de" | "en">().notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: updatedAt(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  event: text("event").$type<NotificationEvent>().notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  status: text("status").$type<NotificationStatus>().notNull().default("queued"),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull().defaultNow(),
  channel: text("channel").$type<Channel>(),
  language: text("language"),
  recipient: text("recipient"),
  subject: text("subject"),
  body: text("body"),
  provider: text("provider"),
  providerMessageId: text("provider_message_id"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  skipReason: text("skip_reason"),
  payload: jsonb("payload").$type<NotificationPayload>().notNull().default({}),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  clickedAt: timestamp("clicked_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const notificationTranslations = pgTable(
  "notification_translations",
  {
    workshopId: uuid("workshop_id")
      .notNull()
      .references(() => workshops.id, { onDelete: "cascade" }),
    sourceHash: text("source_hash").notNull(),
    language: text("language").notNull(),
    subject: text("subject"),
    body: text("body").notNull(),
    model: text("model"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workshopId, t.sourceHash, t.language] })]
);

export const campaignRuns = pgTable("campaign_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  campaign: text("campaign").$type<CampaignKind>().notNull(),
  trigger: text("trigger").$type<"schedule" | "manual">().notNull(),
  audience: integer("audience").notNull().default(0),
  enqueued: integer("enqueued").notNull().default(0),
  triggeredBy: uuid("triggered_by"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Digital inspection and approvals (phase 4)
// ---------------------------------------------------------------------------

export type FindingUrgency = "red" | "yellow" | "green";
export type FindingStatus = "draft" | "sent" | "approved" | "declined" | "withdrawn";
export type FindingAiStatus = "pending" | "done" | "offline" | "failed" | "skipped";

export const inspectionFindings = pgTable("inspection_findings", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by"),
  mechanicId: uuid("mechanic_id").references(() => mechanics.id, { onDelete: "set null" }),
  urgency: text("urgency").$type<FindingUrgency>().notNull(),
  note: text("note"),
  voicePath: text("voice_path"),
  transcript: text("transcript"),
  transcriptSimulated: boolean("transcript_simulated").notNull().default(false),
  titleDe: text("title_de"),
  customerText: text("customer_text"),
  customerTextDe: text("customer_text_de"),
  customerLanguage: text("customer_language"),
  serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
  priceMinCents: integer("price_min_cents"),
  priceMaxCents: integer("price_max_cents"),
  photoPaths: text("photo_paths").array().notNull().default(sql`'{}'::text[]`),
  aiStatus: text("ai_status").$type<FindingAiStatus>().notNull().default("pending"),
  status: text("status").$type<FindingStatus>().notNull().default("draft"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  sentBy: uuid("sent_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const jobVoiceNotes = pgTable("job_voice_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  createdBy: uuid("created_by"),
  mechanicId: uuid("mechanic_id").references(() => mechanics.id, { onDelete: "set null" }),
  audioPath: text("audio_path").notNull(),
  durationSeconds: integer("duration_seconds"),
  transcript: text("transcript"),
  transcriptSimulated: boolean("transcript_simulated").notNull().default(false),
  summaryDe: text("summary_de"),
  language: text("language"),
  status: text("status").$type<"pending" | "done" | "failed">().notNull().default("pending"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Document scans and cost estimates (phase 5)
// ---------------------------------------------------------------------------

/** Fields read from a Zulassungsbescheinigung Teil I. */
export type RegistrationFields = {
  licensePlate?: string | null;
  vin?: string | null;
  hsn?: string | null;
  tsn?: string | null;
  make?: string | null;
  model?: string | null;
  firstRegistration?: string | null;
  nextHuDate?: string | null;
};

export const documentScans = pgTable("document_scans", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  kind: text("kind").$type<"zb1">().notNull().default("zb1"),
  source: text("source").$type<"website" | "werkplan" | "mobile">().notNull(),
  storagePath: text("storage_path"),
  contentType: text("content_type"),
  status: text("status").$type<"extracted" | "failed" | "offline" | "confirmed" | "discarded">().notNull().default("extracted"),
  extracted: jsonb("extracted").$type<RegistrationFields>().notNull().default({}),
  confirmed: jsonb("confirmed").$type<RegistrationFields>(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  confirmedBy: uuid("confirmed_by"),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  deleteAfter: timestamp("delete_after", { withTimezone: true }).notNull(),
  imageDeletedAt: timestamp("image_deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export type EstimateItem = {
  kind: "service" | "part" | "labor";
  serviceId?: string | null;
  description: string;
  quantity: number;
  unitPriceCents: number;
  durationMinutes?: number | null;
};

export const costEstimates = pgTable("cost_estimates", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  number: text("number").notNull(),
  status: text("status").$type<"draft" | "final">().notNull().default("draft"),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
  customerName: text("customer_name"),
  vehicleLabel: text("vehicle_label"),
  licensePlate: text("license_plate"),
  problemDescription: text("problem_description"),
  items: jsonb("items").$type<EstimateItem[]>().notNull().default([]),
  notes: text("notes"),
  vatRate: numeric("vat_rate", { precision: 4, scale: 2, mode: "number" }).notNull().default(19),
  validUntil: date("valid_until", { mode: "string" }),
  createdByAi: boolean("created_by_ai").notNull().default(false),
  createdBy: uuid("created_by"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Phone agent (phase 6)
// ---------------------------------------------------------------------------

export type CallOutcome = "booked" | "rescheduled" | "message" | "transferred" | "info" | "chat_link" | "abandoned";

export const phoneCalls = pgTable("phone_calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => aiConversations.id, { onDelete: "set null" }),
  provider: text("provider").$type<"twilio" | "mock">().notNull(),
  providerCallId: text("provider_call_id").notNull(),
  fromNumber: text("from_number"),
  toNumber: text("to_number"),
  language: text("language"),
  status: text("status").$type<"active" | "completed" | "transferred" | "failed">().notNull().default("active"),
  outcome: text("outcome").$type<CallOutcome>(),
  summaryDe: text("summary_de"),
  verifiedJobIds: uuid("verified_job_ids").array().notNull().default(sql`'{}'::uuid[]`),
  turns: integer("turns").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
});

// ---------------------------------------------------------------------------
// Deposits (phase 7)
// ---------------------------------------------------------------------------

export type DepositStatus = "pending" | "paid" | "refund_pending" | "refunded" | "forfeited" | "cancelled";

export const deposits = pgTable("deposits", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").$type<"service" | "no_show_history">().notNull().default("service"),
  status: text("status").$type<DepositStatus>().notNull().default("pending"),
  provider: text("provider").$type<"stripe" | "mock">(),
  checkoutSessionId: text("checkout_session_id"),
  paymentRef: text("payment_ref"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  refundedAt: timestamp("refunded_at", { withTimezone: true }),
  forfeitedAt: timestamp("forfeited_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Weekly AI digest (phase 8)
// ---------------------------------------------------------------------------

export type DigestRecommendation = { title: string; detail: string; metric: string };

export const aiDigests = pgTable("ai_digests", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  weekStart: date("week_start", { mode: "string" }).notNull(),
  aggregates: jsonb("aggregates").$type<Record<string, unknown>>().notNull(),
  recommendations: jsonb("recommendations").$type<DigestRecommendation[]>().notNull().default([]),
  status: text("status").$type<"done" | "offline" | "failed">().notNull().default("done"),
  model: text("model"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Calendar connectors (phase 9)
// ---------------------------------------------------------------------------

export type ConnectorKind = "email" | "pv_manager" | "wessels_mueller" | "ical";
export type ConnectorChange = "created" | "rescheduled" | "cancelled" | "feed";

export const connectorDeliveries = pgTable("connector_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  workshopId: uuid("workshop_id")
    .notNull()
    .references(() => workshops.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => jobs.id, { onDelete: "set null" }),
  connector: text("connector").$type<ConnectorKind>().notNull(),
  change: text("change").$type<ConnectorChange>().notNull(),
  status: text("status").$type<"sent" | "skipped" | "failed" | "not_supported">().notNull(),
  detail: text("detail"),
  createdAt: createdAt(),
});
