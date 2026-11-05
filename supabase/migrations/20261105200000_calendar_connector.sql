-- Phase 9: calendar connectors and the "Nur Website" plan.
--
-- Workshops with their own DMS/calendar get bookings out of WerkPlan:
--   * iCal feed (pull): signed URL, any calendar that can subscribe;
--   * e-mail export (push): one message per booking change with an .ics
--     attachment, through the outbox (event 'calendar_export');
--   * DMS stubs (PV:Manager, Wessels+Müller): recorded as "not available
--     yet" until the vendors' APIs are integrated.
-- Every push attempt is logged in connector_deliveries.

create table public.connector_deliveries (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  connector text not null check (connector in ('email', 'pv_manager', 'wessels_mueller', 'ical')),
  change text not null check (change in ('created', 'rescheduled', 'cancelled', 'feed')),
  status text not null check (status in ('sent', 'skipped', 'failed', 'not_supported')),
  detail text,
  created_at timestamptz not null default now()
);
create index connector_deliveries_workshop_idx on public.connector_deliveries (workshop_id, created_at desc);
create index connector_deliveries_job_idx on public.connector_deliveries (job_id);

alter table public.connector_deliveries enable row level security;
revoke all privileges on table public.connector_deliveries from public, anon;
grant select on table public.connector_deliveries to authenticated;
create policy deny_anon on public.connector_deliveries as restrictive for all to anon using (false) with check (false);
create policy manager_select on public.connector_deliveries for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

alter table public.notifications drop constraint notifications_event_check;
alter table public.notifications add constraint notifications_event_check check (event in (
  'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
  'vehicle_received', 'ready_for_pickup', 'review_request',
  'campaign_hu', 'campaign_tyres', 'campaign_service',
  'approval_request', 'phone_chat_link', 'deposit_request', 'weekly_digest', 'calendar_export'));

-- Booking changes → one export message, only for workshops with a push
-- connector configured (no outbox noise for everyone else).
create or replace function private.jobs_enqueue_calendar_export()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn jsonb;
  v_change text;
begin
  if coalesce(current_setting('werkplan.suppress_notifications', true), '') = 'on' then
    return null;
  end if;
  select w.settings -> 'connectors' into v_conn from public.workshops w where w.id = new.workshop_id;
  if v_conn is null or not (
    coalesce((v_conn -> 'email' ->> 'enabled')::boolean, false)
    or coalesce(v_conn ->> 'dms', 'none') <> 'none') then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'storniert' then return null; end if;
    v_change := 'created';
  elsif new.status = 'storniert' and old.status <> 'storniert' then
    v_change := 'cancelled';
  elsif new.starts_at is distinct from old.starts_at and new.status <> 'storniert' then
    v_change := 'rescheduled';
  else
    return null;
  end if;
  insert into public.notifications (workshop_id, job_id, event, dedupe_key, payload)
  values (new.workshop_id, new.id, 'calendar_export',
    'export:' || new.id || ':' || v_change || ':' || extract(epoch from new.starts_at)::bigint,
    jsonb_build_object('change', v_change, 'startsAt', new.starts_at))
  on conflict (workshop_id, dedupe_key) do nothing;
  return null;
end;
$$;
revoke all on function private.jobs_enqueue_calendar_export() from public, anon, authenticated;

create trigger jobs_z_enqueue_calendar_export after insert or update on public.jobs
  for each row execute function private.jobs_enqueue_calendar_export();

-- ---------------------------------------------------------------------------
-- Demo: connectors on "Autowerkstatt Nord" (iCal + e-mail export, mock),
-- and a second workshop on the "Nur Website" plan.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_connector_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  so constant uuid := '22222222-2222-4222-8222-222222222222';
  v_tz text := 'Europe/Berlin';
  v_today date := (now() at time zone 'Europe/Berlin')::date;
  m1 constant uuid := 'bbbbbbbb-0000-4000-8000-000000000001';
  m2 constant uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  v_job record;
begin
  update workshops set settings = settings || jsonb_build_object('connectors', jsonb_build_object(
    'ical', jsonb_build_object('enabled', true, 'feedId', 'c0ffee00-0000-4000-8000-00000000a001'),
    'email', jsonb_build_object('enabled', true, 'address', 'kalender@autowerkstatt-nord-bs.de'),
    'dms', 'none'))
  where id = ws;

  -- Second demo workshop: website + AI assistant + messages, no WerkPlan UI.
  insert into workshops (id, slug, name, legal_name, timezone, phone, email, street, postal_code, city, website_url, plan,
                         booking_mode, slot_step_minutes, min_lead_minutes, booking_horizon_days, settings)
  values (so, 'kfz-service-ostend', 'Kfz-Service Ostend', 'Kfz-Service Ostend e. K.', v_tz, '+495317654320',
          'service@kfz-ostend.example', 'Helmstedter Straße 41', '38126', 'Braunschweig', null, 'site_only',
          'instant', 30, 120, 21, '{}'::jsonb)
  on conflict (id) do update set plan = 'site_only', name = excluded.name, legal_name = excluded.legal_name,
    phone = excluded.phone, email = excluded.email, street = excluded.street, postal_code = excluded.postal_code,
    city = excluded.city;

  update workshops set settings = jsonb_build_object(
    'cancellationPolicy', jsonb_build_object('freeCancellationHours', 24,
      'textDe', 'Kostenfrei absagen bis 24 Stunden vor dem Termin.', 'textEn', 'Free cancellation up to 24 hours before.'),
    'notifications', jsonb_build_object('deliveryMode', 'mock'),
    'deposits', jsonb_build_object('mode', 'mock'),
    'connectors', jsonb_build_object(
      'ical', jsonb_build_object('enabled', true, 'feedId', 'c0ffee00-0000-4000-8000-00000000b002'),
      'email', jsonb_build_object('enabled', true, 'address', 'termine@kfz-ostend.example'),
      'dms', 'pv_manager'))
  where id = so;

  perform set_config('werkplan.suppress_notifications', 'on', true);
  delete from notifications where workshop_id = so;
  delete from connector_deliveries where workshop_id in (ws, so);
  delete from booking_requests where workshop_id = so;
  delete from jobs where workshop_id = so;
  delete from communication_consents where workshop_id = so;
  delete from vehicles where workshop_id = so;
  delete from customers where workshop_id = so;
  delete from mechanic_shifts where workshop_id = so;
  delete from workshop_hours where workshop_id = so;
  delete from bays where workshop_id = so;
  delete from services where workshop_id = so;

  insert into workshop_hours (workshop_id, weekday, open_time, close_time)
  select so, d, t.o, t.c from generate_series(1, 5) d
  cross join (values ('07:30'::time, '12:30'::time), ('13:30'::time, '17:00'::time)) t(o, c);
  insert into mechanics (id, workshop_id, name, initials, color_hex, skills, daily_capacity_hours, active) values
    (m1, so, 'Uwe Brinkmann', 'UB', '#2563eb', array['Motor', 'Bremsen', 'Reifen', 'HU/AU'], 8, true),
    (m2, so, 'Katja Lorenz', 'KL', '#16a34a', array['Reifen', 'Elektrik', 'Klimaservice'], 8, true)
  on conflict (id) do update set workshop_id = excluded.workshop_id, name = excluded.name, active = true;
  insert into mechanic_shifts (workshop_id, mechanic_id, weekday, start_time, end_time)
  select so, m, d, t.s, t.e from unnest(array[m1, m2]) m cross join generate_series(1, 5) d
  cross join (values ('07:30'::time, '12:30'::time), ('13:30'::time, '17:00'::time)) t(s, e);
  insert into bays (workshop_id, name, bay_type, sort_order) values
    (so, 'Hebebühne 1', 'hebebuehne', 1), (so, 'Hebebühne 2', 'hebebuehne', 2), (so, 'Reifenplatz', 'reifenmontage', 3);
  insert into services (workshop_id, slug, name_de, name_en, description_de, description_en, category, duration_minutes,
                        buffer_minutes, price_min_cents, price_max_cents, required_bay_type, required_skill, online_bookable, sort_order) values
    (so, 'inspektion', 'Inspektion', 'Inspection', 'Wartung nach Herstellervorgabe mit Stempel im Serviceheft.', 'Service to manufacturer spec, stamped service book.', 'wartung', 120, 15, 15900, 29900, 'hebebuehne', null, true, 10),
    (so, 'oelwechsel', 'Ölwechsel inkl. Filter', 'Oil change incl. filter', 'Motoröl nach Freigabe, neuer Filter.', 'Approved oil, new filter.', 'wartung', 45, 10, 8500, 12900, 'hebebuehne', 'Motor', true, 20),
    (so, 'reifenwechsel', 'Räderwechsel', 'Wheel change', 'Kompletträder umstecken, Luftdruck prüfen.', 'Swap wheels, check pressure.', 'reifen', 30, 5, 3500, 4900, 'reifenmontage', 'Reifen', true, 30),
    (so, 'bremsen-check', 'Bremsen-Check', 'Brake check', 'Beläge, Scheiben, Flüssigkeit prüfen.', 'Pads, discs and fluid checked.', 'bremsen', 30, 5, 0, 0, 'hebebuehne', 'Bremsen', true, 40),
    (so, 'hu-au', 'HU/AU', 'MOT', 'Hauptuntersuchung mit Prüfingenieur.', 'MOT with inspector.', 'pruefung', 45, 15, 13500, 15500, 'hebebuehne', 'HU/AU', true, 50);

  -- A few bookings that came in via the website, already exported.
  insert into customers (workshop_id, name, phone, email, preferred_language) values
    (so, 'Heike Brandt', '+49 151 44556677', 'h.brandt@example.de', 'de'),
    (so, 'Murat Kaya', '+49 176 99887766', 'murat.kaya@example.de', 'tr');
  insert into vehicles (workshop_id, customer_id, license_plate, make, model, model_year, mileage_km)
  select so, c.id, v.plate, v.make, v.model, v.y, v.km
  from customers c join (values ('Heike Brandt', 'BS-HB 220', 'Ford', 'Fiesta', 2018, 64000),
                                ('Murat Kaya', 'BS-MK 77', 'Volkswagen', 'Passat', 2016, 151000)) v(n, plate, make, model, y, km)
    on v.n = c.name where c.workshop_id = so;
  insert into jobs (workshop_id, customer_id, vehicle_id, customer_name, customer_phone, vehicle_make, vehicle_model,
                    license_plate, service_type, service_label, date, slot, starts_at, duration_minutes, buffer_minutes,
                    status, mechanic_id, bay_id, source, created_by_ai, created_at)
  select so, c.id, ve.id, c.name, c.phone, ve.make, ve.model, ve.license_plate, s.slug, s.name_de, x.d,
         x.t, (x.d + x.t::time) at time zone v_tz, s.duration_minutes, s.buffer_minutes, 'angenommen', x.m,
         (select b.id from bays b where b.workshop_id = so and b.bay_type = s.required_bay_type order by b.sort_order limit 1),
         x.src, x.src = 'ai_chat', now() - interval '1 day'
  from (values ('Heike Brandt', 'inspektion', v_today + 2 + (extract(isodow from v_today + 2) > 5)::int * 2, '08:00', m1, 'website'),
               ('Murat Kaya', 'reifenwechsel', v_today + 3 + (extract(isodow from v_today + 3) > 5)::int * 2, '10:00', m2, 'ai_chat'))
       x(n, slug, d, t, m, src)
  join customers c on c.workshop_id = so and c.name = x.n
  join vehicles ve on ve.customer_id = c.id
  join services s on s.workshop_id = so and s.slug = x.slug;
  insert into job_services (job_id, service_id, workshop_id, duration_minutes, price_min_cents, price_max_cents)
  select j.id, s.id, so, s.duration_minutes, s.price_min_cents, s.price_max_cents
  from jobs j join services s on s.workshop_id = so and s.slug = j.service_type where j.workshop_id = so;

  for v_job in select id from jobs where workshop_id = so loop
    insert into connector_deliveries (workshop_id, job_id, connector, change, status, detail, created_at) values
      (so, v_job.id, 'email', 'created', 'sent', 'termine@kfz-ostend.example (simuliert)', now() - interval '1 day'),
      (so, v_job.id, 'pv_manager', 'created', 'not_supported', 'PV:Manager-Schnittstelle noch nicht angebunden – per E-Mail/iCal übertragen', now() - interval '1 day');
  end loop;
end;
$$;
revoke all on function demo_admin.seed_connector_demo() from public, anon, authenticated;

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
  perform demo_admin.seed_analytics_history();
  perform demo_admin.seed_service_history();
  perform demo_admin.seed_communication_demo();
  perform demo_admin.seed_inspection_demo();
  perform demo_admin.seed_estimates_demo();
  perform demo_admin.seed_phone_demo();
  perform demo_admin.seed_deposits_demo();
  perform demo_admin.seed_digest_demo();
  perform demo_admin.seed_connector_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
