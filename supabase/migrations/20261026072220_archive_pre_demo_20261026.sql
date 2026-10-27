-- Snapshot of the private staff-only state before the shared demo conversion.
create schema archive_20261026;
revoke all on schema archive_20261026 from public, anon, authenticated;
create table archive_20261026.mechanics as table public.mechanics;
create table archive_20261026.jobs as table public.jobs;
create table archive_20261026.job_parts as table public.job_parts;
create table archive_20261026.booking_requests as table public.booking_requests;
revoke all on all tables in schema archive_20261026 from public, anon, authenticated;
comment on schema archive_20261026 is 'Copy of WerkPlan data before it became a public demo (2026-10-26). Code: git tag pre-demo-2026-10-26 / branch real-project.';
