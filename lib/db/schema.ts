import { sql } from "drizzle-orm";
import {
  date,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Aufträge (jobs) status pipeline, fixed set — driven by the calendar's
 * status stepper, not user-extensible.
 */
export const jobStatusEnum = pgEnum("job_status", [
  "angenommen",
  "wartet_auf_teile",
  "in_arbeit",
  "fertig",
  "abgeholt",
]);

export const partStatusEnum = pgEnum("part_status", [
  "benoetigt",
  "bestellt",
  "geliefert",
]);

export const mechanics = pgTable("mechanics", {
  id: uuid("id").primaryKey().defaultRandom(),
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
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),

  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),

  vehicleMake: text("vehicle_make").notNull(),
  vehicleModel: text("vehicle_model").notNull(),
  licensePlate: text("license_plate").notNull(),
  // KBA-Schlüsselnummer (Fahrzeugschein Feld 2.1/2.2). Optional — most
  // jobs are entered without it, it just speeds up make/model entry.
  vehicleHsn: text("vehicle_hsn"),
  vehicleTsn: text("vehicle_tsn"),
  // Nullable: booking_requests always has it (booking site requires it),
  // but a manually-created job might not.
  mileageKm: integer("mileage_km"),

  // Same slugs as the booking site's lib/site-config.ts services.
  serviceType: text("service_type").notNull(),
  serviceLabel: text("service_label").notNull(),

  date: date("date", { mode: "string" }).notNull(),
  slot: text("slot").notNull(), // "HH:MM", workshop-local time
  durationMinutes: integer("duration_minutes").notNull(),

  status: jobStatusEnum("status").notNull().default("angenommen"),
  mechanicId: uuid("mechanic_id").references(() => mechanics.id, {
    onDelete: "set null",
  }),

  notes: text("notes"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const jobParts = pgTable("job_parts", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: partStatusEnum("status").notNull().default("benoetigt"),
  etaDate: date("eta_date", { mode: "string" }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Shared contract with the public booking site (autowerkstatt-online-buchung,
 * see supabase/migrations/0001_booking_requests.sql there). Column names
 * are fixed by that contract — do not rename without updating both repos.
 * `status` is intentionally free text (no enum): WerkPlan owns the state
 * machine ("neu" -> accepted/declined) without requiring a shared migration.
 */
export const bookingRequests = pgTable("booking_requests", {
  id: uuid("id").primaryKey().defaultRandom(),

  customerName: text("customer_name").notNull(),
  phone: text("phone").notNull(),
  email: text("email").notNull(),

  vehicleMake: text("vehicle_make").notNull(),
  vehicleModel: text("vehicle_model").notNull(),
  licensePlate: text("license_plate").notNull(),
  mileageKm: integer("mileage_km").notNull(),

  serviceType: text("service_type").notNull(),
  requestedDate: date("requested_date", { mode: "string" }).notNull(),
  requestedSlot: text("requested_slot").notNull(),
  durationMinutes: integer("duration_min").notNull(),

  note: text("note"),

  status: text("status").notNull().default("neu"),
  source: text("source").notNull().default("website"),

  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
