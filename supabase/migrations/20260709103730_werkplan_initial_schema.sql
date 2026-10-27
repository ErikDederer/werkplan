CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TYPE "public"."job_status" AS ENUM('angenommen', 'wartet_auf_teile', 'in_arbeit', 'fertig', 'abgeholt');
CREATE TYPE "public"."part_status" AS ENUM('benoetigt', 'bestellt', 'geliefert');

-- booking_requests is a shared contract with the public booking site
-- (autowerkstatt-online-buchung, supabase/migrations/0001_booking_requests.sql).
-- It may already exist in this Supabase project if that migration ran
-- first, so this is idempotent rather than a plain CREATE TABLE.
CREATE TABLE IF NOT EXISTS "booking_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text NOT NULL,
	"vehicle_make" text NOT NULL,
	"vehicle_model" text NOT NULL,
	"license_plate" text NOT NULL,
	"mileage_km" integer NOT NULL,
	"service_type" text NOT NULL,
	"requested_date" date NOT NULL,
	"requested_slot" text NOT NULL,
	"duration_min" integer NOT NULL,
	"note" text,
	"status" text DEFAULT 'neu' NOT NULL,
	"source" text DEFAULT 'website' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "booking_requests_requested_date_idx" ON "booking_requests" ("requested_date");
CREATE INDEX IF NOT EXISTS "booking_requests_status_idx" ON "booking_requests" ("status");
ALTER TABLE "booking_requests" ENABLE ROW LEVEL SECURITY;

-- Demo has no auth: the anon key needs SELECT so the browser-side
-- Supabase Realtime subscription in WerkPlan's inbox can receive
-- postgres_changes events. Writes still go exclusively through the
-- service-role key server-side (site's lib/actions/booking.ts) or
-- through Drizzle's direct Postgres connection (bypasses RLS). A
-- production version would scope this to authenticated workshop staff.
DROP POLICY IF EXISTS "Demo: allow anon select for realtime" ON "booking_requests";
CREATE POLICY "Demo: allow anon select for realtime" ON "booking_requests"
	FOR SELECT TO anon USING (true);

DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_publication_tables
		WHERE pubname = 'supabase_realtime' AND tablename = 'booking_requests'
	) THEN
		ALTER PUBLICATION supabase_realtime ADD TABLE booking_requests;
	END IF;
END $$;

CREATE TABLE "job_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" "part_status" DEFAULT 'benoetigt' NOT NULL,
	"eta_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"vehicle_make" text NOT NULL,
	"vehicle_model" text NOT NULL,
	"license_plate" text NOT NULL,
	"service_type" text NOT NULL,
	"service_label" text NOT NULL,
	"date" date NOT NULL,
	"slot" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"status" "job_status" DEFAULT 'angenommen' NOT NULL,
	"mechanic_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "mechanics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"initials" text NOT NULL,
	"color_hex" text NOT NULL,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"daily_capacity_hours" numeric(4, 1) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE "job_parts" ADD CONSTRAINT "job_parts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_mechanic_id_mechanics_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanics"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX "jobs_date_idx" ON "jobs" ("date");
CREATE INDEX "jobs_status_idx" ON "jobs" ("status");
CREATE INDEX "jobs_mechanic_id_idx" ON "jobs" ("mechanic_id");
CREATE INDEX "job_parts_job_id_idx" ON "job_parts" ("job_id");
