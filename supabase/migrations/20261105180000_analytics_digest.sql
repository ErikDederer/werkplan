-- Phase 8: analytics and the weekly AI digest for the owner.
--
-- The dashboard computes its figures from jobs, findings and deposits at
-- request time (lib/analytics). The digest stores the aggregates it was
-- given (no personal data) and Claude's 3–5 recommendations; it is shown
-- in the dashboard and mailed to the workshop through the outbox.

create table public.ai_digests (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  week_start date not null,
  aggregates jsonb not null,
  -- [{ title, detail, metric }]
  recommendations jsonb not null default '[]'::jsonb check (jsonb_typeof(recommendations) = 'array'),
  status text not null default 'done' check (status in ('done', 'offline', 'failed')),
  model text,
  created_at timestamptz not null default now(),
  unique (workshop_id, week_start)
);
create index ai_digests_workshop_idx on public.ai_digests (workshop_id, week_start desc);

alter table public.ai_digests enable row level security;
revoke all privileges on table public.ai_digests from public, anon;
grant select on table public.ai_digests to authenticated;
create policy deny_anon on public.ai_digests as restrictive for all to anon using (false) with check (false);
create policy manager_select on public.ai_digests for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

-- Outbox: the digest e-mail goes to the workshop (payload.email), not a customer.
alter table public.notifications drop constraint notifications_event_check;
alter table public.notifications add constraint notifications_event_check check (event in (
  'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
  'vehicle_received', 'ready_for_pickup', 'review_request',
  'campaign_hu', 'campaign_tyres', 'campaign_service',
  'approval_request', 'phone_chat_link', 'deposit_request', 'weekly_digest'));

-- Mondays 05:15 UTC (06:15/07:15 in Germany): digest for the previous week.
select cron.unschedule(jobid) from cron.job where jobname = 'werkplan-weekly-digest';
select cron.schedule('werkplan-weekly-digest', '15 5 * * 1', $$select private.call_werkplan('/api/internal/digest/run')$$);

-- ---------------------------------------------------------------------------
-- Demo: four weeks of history (Thursdays deliberately quiet), a digest.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_analytics_history()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_tz text;
  v_today date;
  v_day date;
  v_attempts int;
  v_service record;
  v_vehicle record;
  v_mech record;
  v_bay record;
  v_start_local timestamp;
  v_starts timestamptz;
  v_job uuid;
  v_status job_status;
  v_noshow boolean;
  v_source text;
  v_r float;
  slots text[] := array['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00'];
begin
  perform setseed(0.1717);
  select timezone into v_tz from workshops where id = ws;
  v_today := (now() at time zone v_tz)::date;

  for v_day in select d::date from generate_series(v_today - 35, v_today - 8, interval '1 day') d loop
    continue when extract(isodow from v_day) > 5;
    -- Thursdays stay quiet so the digest has something to say.
    v_attempts := case when extract(isodow from v_day) = 4 then 9 else 26 end;
    for i in 1..v_attempts loop
      select * into v_service from services where workshop_id = ws and active order by random() limit 1;
      v_start_local := v_day + slots[1 + floor(random() * array_length(slots, 1))::int]::time;
      continue when not exists (
        select 1 from workshop_hours h where h.workshop_id = ws and h.weekday = extract(isodow from v_day)
          and h.open_time <= v_start_local::time
          and h.close_time >= (v_start_local + make_interval(mins => v_service.duration_minutes))::time
          and (v_start_local + make_interval(mins => v_service.duration_minutes))::date = v_day);
      v_starts := v_start_local at time zone v_tz;
      select ve.id, ve.make, ve.model, ve.license_plate, ve.hsn, ve.tsn, ve.mileage_km, c.id as cid, c.name, c.phone
      into v_vehicle from vehicles ve join customers c on c.id = ve.customer_id where ve.workshop_id = ws order by random() limit 1;
      v_r := random();
      v_noshow := v_r < 0.045;
      v_status := case when v_noshow or v_r < 0.11 then 'storniert' when v_r < 0.2 then 'fertig' else 'abgeholt' end;
      v_r := random();
      v_source := case when v_r < 0.34 then 'manual' when v_r < 0.62 then 'website' when v_r < 0.8 then 'phone' else 'ai_chat' end;
      v_job := null;
      <<placing>>
      for v_mech in
        select m.id from mechanics m
        where m.workshop_id = ws and m.active
          and (v_service.required_skill is null or v_service.required_skill = any (m.skills))
          and exists (select 1 from mechanic_shifts sh where sh.mechanic_id = m.id and sh.weekday = extract(isodow from v_day)
            and sh.start_time <= v_start_local::time
            and sh.end_time >= (v_start_local + make_interval(mins => v_service.duration_minutes))::time)
        order by random()
      loop
        for v_bay in
          select b.id from bays b where b.workshop_id = ws and b.active
            and (v_service.required_bay_type is null or b.bay_type = v_service.required_bay_type)
          order by random()
        loop
          begin
            insert into jobs (workshop_id, customer_id, vehicle_id, customer_name, customer_phone, vehicle_make, vehicle_model,
              license_plate, vehicle_hsn, vehicle_tsn, mileage_km, service_type, service_label, date, slot, starts_at,
              duration_minutes, buffer_minutes, status, mechanic_id, bay_id, source, created_by_ai, no_show_at,
              checked_in_at, created_at)
            values (ws, v_vehicle.cid, v_vehicle.id, v_vehicle.name, coalesce(v_vehicle.phone, '+49 531 000000'), v_vehicle.make, v_vehicle.model,
              v_vehicle.license_plate, v_vehicle.hsn, v_vehicle.tsn, v_vehicle.mileage_km, v_service.slug, v_service.name_de, v_day,
              to_char(v_start_local, 'HH24:MI'), v_starts, v_service.duration_minutes, v_service.buffer_minutes,
              v_status, v_mech.id, v_bay.id, v_source, v_source in ('ai_chat', 'phone') and random() < 0.6,
              case when v_noshow then v_starts + interval '30 minutes' end,
              case when v_status <> 'storniert' then v_starts - interval '10 minutes' end,
              v_starts - make_interval(days => 1 + floor(random() * 12)::int))
            returning id into v_job;
            exit placing;
          exception when exclusion_violation then
            null;
          end;
        end loop;
      end loop;
      if v_job is not null then
        insert into job_services (job_id, service_id, workshop_id, duration_minutes, price_min_cents, price_max_cents, position)
        values (v_job, v_service.id, ws, v_service.duration_minutes, v_service.price_min_cents, v_service.price_max_cents, 0);
        if v_noshow then
          update customers set no_show_count = no_show_count + 1 where id = v_vehicle.cid;
        end if;
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function demo_admin.seed_analytics_history() from public, anon, authenticated;

create or replace function demo_admin.seed_digest_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_week date := date_trunc('week', (now() at time zone 'Europe/Berlin')::date)::date - 7;
begin
  delete from ai_digests where workshop_id = ws;
  insert into ai_digests (workshop_id, week_start, aggregates, recommendations, status, model, created_at)
  values (ws, v_week,
    jsonb_build_object(
      'note', 'Demo-Digest (beim Reset hinterlegt)',
      'utilizationByWeekday', jsonb_build_object('Mo', 78, 'Di', 81, 'Mi', 74, 'Do', 38, 'Fr', 69),
      'noShowRatePercent', 4.6,
      'approvalRatePercent', 62,
      'sources', jsonb_build_object('Website', 29, 'KI-Chat', 18, 'Telefon', 19, 'Manuell', 34)),
    jsonb_build_array(
      jsonb_build_object('title', 'Donnerstag füllen: Klima-Aktion',
        'detail', 'Donnerstags waren die Hebebühnen nur zu 38 % belegt (andere Tage 70–80 %). Eine Klimaservice-Aktion „Donnerstag 15 % günstiger“ per Kampagne an Kunden mit Werbe-Einwilligung würde die Lücke mit einer kurzen, gut planbaren Leistung füllen.',
        'metric', 'Auslastung Do 38 %'),
      jsonb_build_object('title', 'Zahnriemen-Termine mit Anzahlung absichern',
        'detail', 'Zwei der drei Nichterscheinen betrafen lange Termine über 3 Stunden. Die Anzahlung für Zahnriemen und Stoßdämpfer ist aktiv; prüfen Sie, ob sie auch für Bremsen komplett (2 Std.) sinnvoll ist.',
        'metric', 'Nichterscheinen 4,6 %'),
      jsonb_build_object('title', 'Freigaben schneller verschicken',
        'detail', 'Befunde wurden im Schnitt 70 Minuten nach dem Foto an den Kunden geschickt; Freigaben, die innerhalb von 30 Minuten rausgingen, wurden häufiger angenommen. Den Meister bei offenen Befunden in der App erinnern.',
        'metric', 'Freigabequote 62 %'),
      jsonb_build_object('title', 'KI-Chat auf der Startseite sichtbarer machen',
        'detail', 'Buchungen über den KI-Chat haben eine höhere Quote an Zusatzleistungen. Ein Hinweis „Termin per Chat – auch auf Türkisch, Russisch, Arabisch“ im Hero-Bereich könnte den Anteil erhöhen.',
        'metric', 'KI-Chat 18 % der Buchungen')),
    'done', 'seed', now() - interval '2 days');
end;
$$;
revoke all on function demo_admin.seed_digest_demo() from public, anon, authenticated;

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
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
