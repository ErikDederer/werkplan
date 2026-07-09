CREATE EXTENSION IF NOT EXISTS pgcrypto;--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('angenommen', 'wartet_auf_teile', 'in_arbeit', 'fertig', 'abgeholt');--> statement-breakpoint
CREATE TYPE "public"."part_status" AS ENUM('benoetigt', 'bestellt', 'geliefert');--> statement-breakpoint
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
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "booking_requests_requested_date_idx" ON "booking_requests" ("requested_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "booking_requests_status_idx" ON "booking_requests" ("status");--> statement-breakpoint
ALTER TABLE "booking_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Demo has no auth: the anon key needs SELECT so the browser-side
-- Supabase Realtime subscription in WerkPlan's inbox can receive
-- postgres_changes events. Writes still go exclusively through the
-- service-role key server-side (site's lib/actions/booking.ts) or
-- through Drizzle's direct Postgres connection (bypasses RLS). A
-- production version would scope this to authenticated workshop staff.
DROP POLICY IF EXISTS "Demo: allow anon select for realtime" ON "booking_requests";--> statement-breakpoint
CREATE POLICY "Demo: allow anon select for realtime" ON "booking_requests"
	FOR SELECT TO anon USING (true);--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_publication_tables
		WHERE pubname = 'supabase_realtime' AND tablename = 'booking_requests'
	) THEN
		ALTER PUBLICATION supabase_realtime ADD TABLE booking_requests;
	END IF;
END $$;--> statement-breakpoint
CREATE TABLE "job_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" "part_status" DEFAULT 'benoetigt' NOT NULL,
	"eta_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE "mechanics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"initials" text NOT NULL,
	"color_hex" text NOT NULL,
	"skills" text[] DEFAULT '{}'::text[] NOT NULL,
	"daily_capacity_hours" numeric(4, 1) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_parts" ADD CONSTRAINT "job_parts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_mechanic_id_mechanics_id_fk" FOREIGN KEY ("mechanic_id") REFERENCES "public"."mechanics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobs_date_idx" ON "jobs" ("date");--> statement-breakpoint
CREATE INDEX "jobs_status_idx" ON "jobs" ("status");--> statement-breakpoint
CREATE INDEX "jobs_mechanic_id_idx" ON "jobs" ("mechanic_id");--> statement-breakpoint
CREATE INDEX "job_parts_job_id_idx" ON "job_parts" ("job_id");