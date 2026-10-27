-- Platform foundation: multi-tenant workshops, plans/feature flags, service
-- catalog, resources (mechanic shifts/absences, bays), customers + vehicles,
-- communication consents, AI audit log, and time-range based scheduling on
-- jobs with database-enforced double-booking protection.
--
-- Access model (see docs/decisions.md):
-- * WerkPlan's server talks to Postgres through a privileged Drizzle
--   connection (bypasses RLS) and scopes every query by the signed-in
--   member's workshop_id in code.
-- * Supabase-client paths (WerkPlan Mobile, future Edge Functions acting as
--   a user) go through RLS scoped by workshop_members.
-- * anon gets nothing.

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.workshop_plan as enum ('site_only', 'basic', 'pro', 'ai');
create type public.member_role as enum ('owner', 'meister', 'mechanic');
create type public.bay_type as enum ('hebebuehne', 'reifenmontage', 'achsvermessung', 'arbeitsplatz');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Workshops, members, plans, opening hours
-- ---------------------------------------------------------------------------

create table public.workshops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,48}$'),
  name text not null,
  legal_name text,
  timezone text not null default 'Europe/Berlin',
  phone text,
  email text,
  street text,
  postal_code text,
  city text,
  website_url text,
  plan public.workshop_plan not null default 'pro',
  -- 'instant': the website books a free slot immediately; 'request': it
  -- only files a booking_request that staff accept or decline.
  booking_mode text not null default 'instant' check (booking_mode in ('instant', 'request')),
  slot_step_minutes integer not null default 30 check (slot_step_minutes in (15, 30, 60)),
  min_lead_minutes integer not null default 240 check (min_lead_minutes between 0 and 20160),
  booking_horizon_days integer not null default 28 check (booking_horizon_days between 1 and 180),
  -- sha256 hex of the per-workshop API key the public website uses to call
  -- WerkPlan's booking API. The key itself is never stored.
  site_api_key_hash text unique,
  -- FAQ, cancellation policy, Google review URL, … validated in app code
  -- (lib/domain/workshop-settings.ts).
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger workshops_set_updated_at before update on public.workshops
  for each row execute function public.set_updated_at();

-- Per-workshop overrides on top of the plan's default feature set
-- (lib/domain/features.ts).
create table public.workshop_features (
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  feature text not null check (feature ~ '^[a-z_]{2,64}$'),
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  primary key (workshop_id, feature)
);

create table public.workshop_hours (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7), -- ISO: 1 = Monday
  open_time time not null,
  close_time time not null,
  check (close_time > open_time)
);
create index workshop_hours_workshop_idx on public.workshop_hours (workshop_id, weekday);

create table public.workshop_closures (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text,
  check (ends_on >= starts_on)
);
create index workshop_closures_workshop_idx on public.workshop_closures (workshop_id, starts_on);

-- ---------------------------------------------------------------------------
-- Resources
-- ---------------------------------------------------------------------------

alter table public.mechanics
  add column workshop_id uuid references public.workshops (id) on delete cascade,
  add column active boolean not null default true;

create table public.workshop_members (
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  -- Set for role = 'mechanic': which mechanics row this login is.
  mechanic_id uuid references public.mechanics (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workshop_id, user_id)
);
create index workshop_members_user_idx on public.workshop_members (user_id);
create unique index workshop_members_mechanic_uidx on public.workshop_members (mechanic_id) where mechanic_id is not null;

create table public.mechanic_shifts (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  mechanic_id uuid not null references public.mechanics (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);
create index mechanic_shifts_mechanic_idx on public.mechanic_shifts (mechanic_id, weekday);
create index mechanic_shifts_workshop_idx on public.mechanic_shifts (workshop_id);

create table public.mechanic_absences (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  mechanic_id uuid not null references public.mechanics (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text not null default 'urlaub' check (reason in ('urlaub', 'krank', 'schulung', 'sonstiges')),
  note text,
  check (ends_on >= starts_on)
);
create index mechanic_absences_mechanic_idx on public.mechanic_absences (mechanic_id, starts_on);
create index mechanic_absences_workshop_idx on public.mechanic_absences (workshop_id);

create table public.bays (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  name text not null,
  bay_type public.bay_type not null,
  active boolean not null default true,
  sort_order integer not null default 0
);
create index bays_workshop_idx on public.bays (workshop_id);

-- ---------------------------------------------------------------------------
-- Service catalog
-- ---------------------------------------------------------------------------

create table public.services (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]{2,64}$'),
  name_de text not null,
  name_en text not null,
  description_de text,
  description_en text,
  category text not null check (category in (
    'wartung', 'reifen', 'bremsen', 'pruefung', 'klima',
    'diagnose', 'motor', 'fahrwerk', 'elektrik', 'karosserie'
  )),
  duration_minutes integer not null check (duration_minutes between 5 and 1440),
  -- Cleanup/handover time after the job during which the mechanic and bay
  -- stay blocked.
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 240),
  price_min_cents integer not null check (price_min_cents >= 0),
  price_max_cents integer check (price_max_cents is null or price_max_cents >= price_min_cents),
  required_bay_type public.bay_type,
  required_skill text,
  online_bookable boolean not null default true,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workshop_id, slug)
);
create trigger services_set_updated_at before update on public.services
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Customers, vehicles, consents
-- ---------------------------------------------------------------------------

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  name text not null,
  phone text,
  email text,
  -- ISO 639 code; all follow-up communication uses this language.
  preferred_language text not null default 'de' check (preferred_language ~ '^[a-z]{2,3}$'),
  no_show_count integer not null default 0 check (no_show_count >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_workshop_phone_idx on public.customers (workshop_id, phone);
create index customers_workshop_email_idx on public.customers (workshop_id, lower(email));
create trigger customers_set_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  license_plate text,
  vin text check (vin is null or vin ~ '^[A-HJ-NPR-Z0-9]{17}$'),
  hsn text check (hsn is null or hsn ~ '^[0-9]{4}$'),
  tsn text check (tsn is null or tsn ~ '^[A-Z0-9]{3}$'),
  make text not null,
  model text not null,
  model_year smallint check (model_year is null or model_year between 1950 and 2100),
  first_registration date,
  next_hu_date date,
  mileage_km integer check (mileage_km is null or mileage_km >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vehicles_workshop_plate_idx on public.vehicles (workshop_id, license_plate);
create index vehicles_customer_idx on public.vehicles (customer_id);
create index vehicles_workshop_hu_idx on public.vehicles (workshop_id, next_hu_date);
create trigger vehicles_set_updated_at before update on public.vehicles
  for each row execute function public.set_updated_at();

create table public.communication_consents (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  customer_id uuid not null references public.customers (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'whatsapp')),
  purpose text not null check (purpose in ('transactional', 'marketing')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  source text not null check (source in ('website', 'ai_chat', 'phone', 'werkplan', 'mobile')),
  consent_version text not null,
  check (revoked_at is null or revoked_at >= granted_at)
);
create unique index communication_consents_active_uidx
  on public.communication_consents (customer_id, channel, purpose) where revoked_at is null;
create index communication_consents_workshop_idx on public.communication_consents (workshop_id);

-- ---------------------------------------------------------------------------
-- AI audit log (what was proposed, what was executed)
-- ---------------------------------------------------------------------------

create table public.ai_audit_log (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  conversation_id uuid,
  channel text not null check (channel in ('chat', 'phone', 'werkplan', 'mobile', 'system')),
  action text not null,
  status text not null check (status in ('proposed', 'executed', 'rejected', 'failed')),
  model text,
  -- Minimized payloads: no free-text personal data beyond what the action needs.
  input jsonb,
  output jsonb,
  actor_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index ai_audit_log_workshop_idx on public.ai_audit_log (workshop_id, created_at desc);
create index ai_audit_log_conversation_idx on public.ai_audit_log (conversation_id);

-- ---------------------------------------------------------------------------
-- Demo workshop + backfill of existing rows
-- ---------------------------------------------------------------------------

insert into public.workshops (id, slug, name, legal_name, phone, email, street, postal_code, city, plan, min_lead_minutes)
values (
  '11111111-1111-4111-8111-111111111111', 'autowerkstatt-nord', 'Autowerkstatt Nord', 'Autowerkstatt Nord GmbH',
  '+495312345670', 'info@autowerkstatt-nord-bs.de', 'Broitzemer Straße 200', '38102', 'Braunschweig', 'ai', 120
);

update public.mechanics set workshop_id = '11111111-1111-4111-8111-111111111111' where workshop_id is null;
alter table public.mechanics alter column workshop_id set not null;
create index mechanics_workshop_idx on public.mechanics (workshop_id);

-- Every existing auth user is staff of the one existing workshop (the
-- owner's account and the shared demo login).
insert into public.workshop_members (workshop_id, user_id, role)
select '11111111-1111-4111-8111-111111111111', u.id, 'owner'
from auth.users u
where not u.is_anonymous
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Jobs: tenancy, links, time ranges, overlap protection
-- ---------------------------------------------------------------------------

alter table public.jobs
  add column workshop_id uuid references public.workshops (id) on delete cascade,
  add column customer_id uuid references public.customers (id) on delete set null,
  add column vehicle_id uuid references public.vehicles (id) on delete set null,
  add column bay_id uuid references public.bays (id) on delete set null,
  add column buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 240),
  add column starts_at timestamptz,
  add column ends_at timestamptz,
  add column blocked_until timestamptz,
  add column source text not null default 'manual' check (source in ('manual', 'website', 'ai_chat', 'phone', 'mobile')),
  add column created_by_ai boolean not null default false;

update public.jobs set workshop_id = '11111111-1111-4111-8111-111111111111' where workshop_id is null;

-- starts_at is canonical; date/slot are kept as workshop-local mirrors so
-- existing readers (calendar grid, mobile app) keep working. Writers may
-- set either: changing date/slot without touching starts_at moves the job.
create or replace function public.jobs_sync_schedule()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  tz text;
begin
  select w.timezone into tz from public.workshops w where w.id = new.workshop_id;
  tz := coalesce(tz, 'Europe/Berlin');

  if new.starts_at is null
    or (tg_op = 'UPDATE'
      and new.starts_at is not distinct from old.starts_at
      and (new.date is distinct from old.date or new.slot is distinct from old.slot)) then
    new.starts_at := (new.date + new.slot::time) at time zone tz;
  end if;

  new.date := (new.starts_at at time zone tz)::date;
  new.slot := to_char(new.starts_at at time zone tz, 'HH24:MI');
  new.ends_at := new.starts_at + make_interval(mins => new.duration_minutes);
  new.blocked_until := new.ends_at + make_interval(mins => new.buffer_minutes);
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create trigger jobs_sync_schedule before insert or update on public.jobs
  for each row execute function public.jobs_sync_schedule();

-- Fire the trigger once for existing rows to fill starts_at/ends_at.
update public.jobs set slot = slot;

alter table public.jobs
  alter column workshop_id set not null,
  alter column starts_at set not null,
  alter column ends_at set not null,
  alter column blocked_until set not null,
  add column time_range tstzrange generated always as (tstzrange(starts_at, blocked_until, '[)')) stored,
  add constraint jobs_ends_after_start check (ends_at > starts_at);

-- The real double-booking guard: concurrent inserts/updates that would
-- overlap a mechanic's or a bay's time fail with SQLSTATE 23P01, no matter
-- which client (WerkPlan, website API, mobile, AI agent) wrote them.
alter table public.jobs
  add constraint jobs_no_mechanic_overlap
    exclude using gist (mechanic_id with =, time_range with &&)
    where (mechanic_id is not null and status <> 'storniert'),
  add constraint jobs_no_bay_overlap
    exclude using gist (bay_id with =, time_range with &&)
    where (bay_id is not null and status <> 'storniert');

create index jobs_workshop_starts_idx on public.jobs (workshop_id, starts_at);
create index jobs_customer_idx on public.jobs (customer_id);
create index jobs_vehicle_idx on public.jobs (vehicle_id);

-- Which catalog services a job consists of (a booking can combine several,
-- e.g. Inspektion + Klimaservice). Durations/prices are snapshotted.
create table public.job_services (
  job_id uuid not null references public.jobs (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete restrict,
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  duration_minutes integer not null check (duration_minutes > 0),
  price_min_cents integer not null check (price_min_cents >= 0),
  price_max_cents integer,
  position smallint not null default 0,
  primary key (job_id, service_id)
);
create index job_services_workshop_idx on public.job_services (workshop_id);
create index job_services_service_idx on public.job_services (service_id);

-- ---------------------------------------------------------------------------
-- Booking requests: tenancy + links. email/mileage become optional because
-- AI chat and phone bookings may not collect them.
-- ---------------------------------------------------------------------------

alter table public.booking_requests
  add column workshop_id uuid references public.workshops (id) on delete cascade,
  add column service_id uuid references public.services (id) on delete set null,
  add column customer_id uuid references public.customers (id) on delete set null,
  add column vehicle_id uuid references public.vehicles (id) on delete set null,
  add column job_id uuid references public.jobs (id) on delete set null,
  add column starts_at timestamptz,
  add column vehicle_hsn text,
  add column vehicle_tsn text,
  add column preferred_language text not null default 'de' check (preferred_language ~ '^[a-z]{2,3}$'),
  alter column email drop not null,
  alter column mileage_km drop not null;

update public.booking_requests set workshop_id = '11111111-1111-4111-8111-111111111111' where workshop_id is null;
alter table public.booking_requests alter column workshop_id set not null;
create index booking_requests_workshop_status_idx on public.booking_requests (workshop_id, status);

-- ---------------------------------------------------------------------------
-- RLS helpers (security definer so policies don't recurse into
-- workshop_members' own RLS)
-- ---------------------------------------------------------------------------

create or replace function public.is_workshop_member(ws uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workshop_members m
    where m.workshop_id = ws and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_workshop_role(ws uuid, roles public.member_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workshop_members m
    where m.workshop_id = ws and m.user_id = (select auth.uid()) and m.role = any (roles)
  );
$$;

create or replace function public.current_mechanic_id(ws uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.mechanic_id from public.workshop_members m
  where m.workshop_id = ws and m.user_id = (select auth.uid());
$$;

revoke all on function public.is_workshop_member(uuid) from public, anon;
revoke all on function public.has_workshop_role(uuid, public.member_role[]) from public, anon;
revoke all on function public.current_mechanic_id(uuid) from public, anon;
grant execute on function public.is_workshop_member(uuid) to authenticated;
grant execute on function public.has_workshop_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.current_mechanic_id(uuid) to authenticated;

-- Mechanics may update their own jobs (status, notes) through RLS, but
-- only owners/Meister may move, reassign or re-scope a job. Requests
-- without a JWT (WerkPlan's server connection, cron) are not affected.
create or replace function public.jobs_guard_member_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or public.has_workshop_role(old.workshop_id, array['owner', 'meister']::public.member_role[]) then
    return new;
  end if;
  if new.workshop_id is distinct from old.workshop_id
    or new.date is distinct from old.date
    or new.slot is distinct from old.slot
    or new.starts_at is distinct from old.starts_at
    or new.duration_minutes is distinct from old.duration_minutes
    or new.mechanic_id is distinct from old.mechanic_id
    or new.bay_id is distinct from old.bay_id
    or new.customer_id is distinct from old.customer_id
    or new.vehicle_id is distinct from old.vehicle_id then
    raise exception 'Nur Meister dürfen Termine verschieben oder neu zuweisen.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Named so it sorts before jobs_sync_schedule (BEFORE triggers fire
-- alphabetically) and sees the caller's raw change.
create trigger jobs_a_guard_member_update before update on public.jobs
  for each row execute function public.jobs_guard_member_update();

-- ---------------------------------------------------------------------------
-- Grants + policies
-- ---------------------------------------------------------------------------

-- Replace the blanket deny from 20260929110402 (which also blocked
-- authenticated) with: anon denied, authenticated scoped by membership.
-- The old permissive "Mobile demo: anon …" policies go away entirely.
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['booking_requests', 'jobs', 'job_parts', 'mechanics'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
  end loop;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'workshops', 'workshop_features', 'workshop_members', 'workshop_hours', 'workshop_closures',
    'mechanics', 'mechanic_shifts', 'mechanic_absences', 'bays', 'services',
    'customers', 'vehicles', 'communication_consents', 'ai_audit_log',
    'jobs', 'job_parts', 'job_services', 'booking_requests'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all privileges on table public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format(
      'create policy deny_anon on public.%I as restrictive for all to anon using (false) with check (false)', t);
  end loop;
end $$;

-- Readable by every member, writable by owners/Meister.
do $$
declare
  t text;
begin
  foreach t in array array[
    'workshop_hours', 'workshop_closures', 'mechanics', 'mechanic_shifts', 'mechanic_absences',
    'bays', 'services', 'customers', 'vehicles', 'communication_consents', 'job_services'
  ] loop
    execute format(
      'create policy member_select on public.%I for select to authenticated using (public.is_workshop_member(workshop_id))', t);
    execute format(
      'create policy manager_write on public.%I for all to authenticated '
      'using (public.has_workshop_role(workshop_id, array[''owner'', ''meister'']::public.member_role[])) '
      'with check (public.has_workshop_role(workshop_id, array[''owner'', ''meister'']::public.member_role[]))', t);
  end loop;
end $$;

create policy member_select on public.workshops for select to authenticated
  using (public.is_workshop_member(id));
create policy owner_update on public.workshops for update to authenticated
  using (public.has_workshop_role(id, array['owner']::public.member_role[]))
  with check (public.has_workshop_role(id, array['owner']::public.member_role[]));

create policy member_select on public.workshop_features for select to authenticated
  using (public.is_workshop_member(workshop_id));

create policy member_select on public.workshop_members for select to authenticated
  using (public.is_workshop_member(workshop_id));
create policy owner_write on public.workshop_members for all to authenticated
  using (public.has_workshop_role(workshop_id, array['owner']::public.member_role[]))
  with check (public.has_workshop_role(workshop_id, array['owner']::public.member_role[]));

create policy manager_select on public.ai_audit_log for select to authenticated
  using (public.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

create policy manager_all on public.booking_requests for all to authenticated
  using (public.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]))
  with check (public.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

create policy member_select on public.jobs for select to authenticated
  using (public.is_workshop_member(workshop_id));
create policy manager_write on public.jobs for all to authenticated
  using (public.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]))
  with check (public.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy mechanic_update_own on public.jobs for update to authenticated
  using (mechanic_id = public.current_mechanic_id(workshop_id))
  with check (mechanic_id = public.current_mechanic_id(workshop_id));

create policy member_select on public.job_parts for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and public.is_workshop_member(j.workshop_id)));
create policy manager_write on public.job_parts for all to authenticated
  using (exists (
    select 1 from public.jobs j where j.id = job_id
      and public.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])))
  with check (exists (
    select 1 from public.jobs j where j.id = job_id
      and public.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])));
create policy mechanic_update_own on public.job_parts for update to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and j.mechanic_id = public.current_mechanic_id(j.workshop_id)))
  with check (exists (select 1 from public.jobs j where j.id = job_id and j.mechanic_id = public.current_mechanic_id(j.workshop_id)));
