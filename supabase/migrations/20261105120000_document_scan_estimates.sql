-- Phase 5: registration document scan (Zulassungsbescheinigung Teil I) and
-- cost estimates (Kostenvoranschlag).
--
-- Scans: the image goes to the private bucket 'documents'
-- (<workshop_id>/scans/<id>.<ext>), Claude vision extracts the fields, a
-- person confirms or corrects them before anything is saved on a vehicle.
-- Images are deleted after the retention period (default 30 days,
-- unconfirmed uploads after 24 h) by /api/internal/retention/run, which
-- pg_cron calls daily – Storage objects can only be deleted through the
-- Storage API, not with SQL.
--
-- Estimates: AI drafts line items from the problem description, the car
-- and the catalog; the Meister edits; WerkPlan exports a PDF.

create table public.document_scans (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  kind text not null default 'zb1' check (kind in ('zb1')),
  source text not null check (source in ('website', 'werkplan', 'mobile')),
  -- null once the image was deleted (retention); extracted data stays.
  storage_path text,
  content_type text,
  status text not null default 'extracted'
    check (status in ('extracted', 'failed', 'offline', 'confirmed', 'discarded')),
  extracted jsonb not null default '{}'::jsonb,
  -- What the person actually saved (may differ from extracted).
  confirmed jsonb,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  customer_id uuid references public.customers (id) on delete set null,
  delete_after timestamptz not null default now() + interval '24 hours',
  image_deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index document_scans_workshop_idx on public.document_scans (workshop_id, created_at desc);
create index document_scans_retention_idx on public.document_scans (delete_after) where storage_path is not null;
create index document_scans_vehicle_idx on public.document_scans (vehicle_id);
create index document_scans_customer_idx on public.document_scans (customer_id);
create index document_scans_confirmed_by_idx on public.document_scans (confirmed_by);

create table public.cost_estimates (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  number text not null,
  status text not null default 'draft' check (status in ('draft', 'final')),
  job_id uuid references public.jobs (id) on delete set null,
  customer_id uuid references public.customers (id) on delete set null,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  -- Snapshot for the document (customer/vehicle may change later).
  customer_name text,
  vehicle_label text,
  license_plate text,
  problem_description text check (length(problem_description) <= 3000),
  -- [{ kind: 'service'|'part'|'labor', serviceId?, description, quantity, unitPriceCents, durationMinutes? }]
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  notes text check (length(notes) <= 2000),
  vat_rate numeric(4, 2) not null default 19,
  valid_until date,
  created_by_ai boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workshop_id, number)
);
create index cost_estimates_workshop_idx on public.cost_estimates (workshop_id, created_at desc);
create index cost_estimates_job_idx on public.cost_estimates (job_id);
create index cost_estimates_customer_idx on public.cost_estimates (customer_id);
create index cost_estimates_vehicle_idx on public.cost_estimates (vehicle_id);
create index cost_estimates_created_by_idx on public.cost_estimates (created_by);

create trigger cost_estimates_set_updated_at before update on public.cost_estimates
  for each row execute function private.set_updated_at();

-- KV-2026-0001 … per workshop and year.
create or replace function private.next_estimate_number(p_workshop uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select 'KV-' || extract(year from now())::int || '-' || lpad((count(*) + 1)::text, 4, '0')
  from public.cost_estimates
  where workshop_id = p_workshop and number like 'KV-' || extract(year from now())::int || '-%';
$$;
revoke all on function private.next_estimate_number(uuid) from public, anon, authenticated;

-- RLS: managers read; all writes through WerkPlan.
alter table public.document_scans enable row level security;
alter table public.cost_estimates enable row level security;
revoke all privileges on table public.document_scans, public.cost_estimates from public, anon;
grant select on table public.document_scans, public.cost_estimates to authenticated;
create policy deny_anon on public.document_scans as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.cost_estimates as restrictive for all to anon using (false) with check (false);
create policy manager_select on public.document_scans for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_select on public.cost_estimates for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

-- Storage: documents are readable for owner/Meister of the workshop only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists werkplan_documents_select on storage.objects;
create policy werkplan_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'documents'
    and private.has_workshop_role(private.storage_workshop_id(name), array['owner', 'meister']::public.member_role[]));

-- Daily retention run (images of scans, orphaned inspection media).
select cron.unschedule(jobid) from cron.job where jobname = 'werkplan-retention';
select cron.schedule('werkplan-retention', '17 3 * * *', $$select private.call_werkplan('/api/internal/retention/run')$$);

-- ---------------------------------------------------------------------------
-- Demo: two estimates (one AI draft, one final) and a confirmed scan record.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_estimates_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v record;
  s_brake record;
  s_disc record;
  s_diag record;
begin
  delete from cost_estimates where workshop_id = ws;
  delete from document_scans where workshop_id = ws;
  select id, name_de, price_max_cents, duration_minutes into s_brake from services where workshop_id = ws and slug = 'bremsbelaege-vorne';
  select id, name_de, price_max_cents, duration_minutes into s_disc from services where workshop_id = ws and slug = 'bremsen-komplett';
  select id, name_de, price_max_cents, duration_minutes into s_diag from services where workshop_id = ws and slug = 'fehlerdiagnose';

  select ve.id, ve.make, ve.model, ve.license_plate, c.id as cid, c.name into v
  from vehicles ve join customers c on c.id = ve.customer_id
  where ve.workshop_id = ws and ve.license_plate = 'BS-TB 412';
  insert into cost_estimates (workshop_id, number, status, customer_id, vehicle_id, customer_name, vehicle_label,
    license_plate, problem_description, items, notes, valid_until, created_by_ai, created_at)
  values (ws, 'KV-' || extract(year from now())::int || '-0001', 'final', v.cid, v.id, v.name, v.make || ' ' || v.model,
    v.license_plate, 'Bremsen quietschen vorne, Lenkrad vibriert beim Bremsen aus höherer Geschwindigkeit.',
    jsonb_build_array(
      jsonb_build_object('kind', 'service', 'serviceId', s_disc.id, 'description', s_disc.name_de || ' – Vorderachse',
        'quantity', 1, 'unitPriceCents', s_disc.price_max_cents, 'durationMinutes', s_disc.duration_minutes),
      jsonb_build_object('kind', 'part', 'description', 'Bremsflüssigkeit DOT 4 (1 l)', 'quantity', 1, 'unitPriceCents', 1890)),
    'Preise inkl. Material. Bremsflüssigkeitswechsel empfohlen (letzter Wechsel vor über 2 Jahren).',
    current_date + 30, true, now() - interval '3 days');

  select ve.id, ve.make, ve.model, ve.license_plate, c.id as cid, c.name into v
  from vehicles ve join customers c on c.id = ve.customer_id
  where ve.workshop_id = ws and ve.license_plate = 'WF-MY 345';
  insert into cost_estimates (workshop_id, number, status, customer_id, vehicle_id, customer_name, vehicle_label,
    license_plate, problem_description, items, valid_until, created_by_ai, created_at)
  values (ws, 'KV-' || extract(year from now())::int || '-0002', 'draft', v.cid, v.id, v.name, v.make || ' ' || v.model,
    v.license_plate, 'Motorkontrollleuchte an, Auto ruckelt beim Beschleunigen. Bremsen vorne laut Kunde schwach.',
    jsonb_build_array(
      jsonb_build_object('kind', 'service', 'serviceId', s_diag.id, 'description', s_diag.name_de,
        'quantity', 1, 'unitPriceCents', s_diag.price_max_cents, 'durationMinutes', s_diag.duration_minutes),
      jsonb_build_object('kind', 'service', 'serviceId', s_brake.id, 'description', s_brake.name_de,
        'quantity', 1, 'unitPriceCents', s_brake.price_max_cents, 'durationMinutes', s_brake.duration_minutes)),
    current_date + 30, true, now() - interval '2 hours');

  -- A confirmed website scan (image already deleted by retention).
  insert into document_scans (workshop_id, source, storage_path, status, extracted, confirmed, confirmed_at,
    vehicle_id, customer_id, delete_after, image_deleted_at, created_at)
  select ws, 'website', null, 'confirmed',
    jsonb_build_object('licensePlate', ve.license_plate, 'vin', ve.vin, 'hsn', ve.hsn, 'tsn', ve.tsn,
      'make', ve.make, 'model', ve.model, 'firstRegistration', ve.first_registration),
    jsonb_build_object('licensePlate', ve.license_plate, 'vin', ve.vin),
    now() - interval '40 days', ve.id, ve.customer_id, now() - interval '10 days', now() - interval '10 days', now() - interval '40 days'
  from vehicles ve where ve.workshop_id = ws and ve.license_plate = 'BS-OP 908';
end;
$$;
revoke all on function demo_admin.seed_estimates_demo() from public, anon, authenticated;

create or replace function demo_admin.reset_werkplan_demo()
returns table (job_count int, customer_count int, request_count int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('werkplan.suppress_notifications', 'on', true);
  delete from notifications where workshop_id = '11111111-1111-4111-8111-111111111111';
  delete from campaign_runs where workshop_id = '11111111-1111-4111-8111-111111111111';
  delete from notification_templates where workshop_id = '11111111-1111-4111-8111-111111111111';
  return query select * from demo_admin.reset_werkplan_demo_core();
  perform demo_admin.apply_demo_communication_settings();
  perform demo_admin.seed_service_history();
  perform demo_admin.seed_communication_demo();
  perform demo_admin.seed_inspection_demo();
  perform demo_admin.seed_estimates_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
