-- Phase 3: customer communication (confirmations, reminders, status
-- updates, review requests, campaigns).
--
-- notifications is outbox and send log in one: every message is a row
-- with a per-workshop dedupe_key, so enqueueing is idempotent no matter
-- how often a trigger or campaign run fires. Rows are enqueued without
-- channel or text; the dispatcher (lib/notifications/dispatch.ts) picks
-- the channel, checks consent and renders at send time, then stores what
-- was actually sent.
--
-- Job events are enqueued by triggers, so a status change from the mobile
-- app (RLS, no server code involved) notifies the customer just like one
-- from WerkPlan.

-- ---------------------------------------------------------------------------
-- Columns on existing tables
-- ---------------------------------------------------------------------------

-- Vehicle physically at the workshop ("Fahrzeug angenommen").
alter table public.jobs add column checked_in_at timestamptz;
-- Customer confirmed the appointment via the reminder link.
alter table public.jobs add column customer_confirmed_at timestamptz;

-- One-click unsubscribe per channel; overrides consent until the customer
-- opts in again (recordConsents removes the channel).
alter table public.customers add column opted_out_channels text[] not null default '{}'
  check (opted_out_channels <@ array['email', 'sms', 'whatsapp']);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  event text not null,
  -- 'sms' text is also used for WhatsApp.
  channel text not null check (channel in ('email', 'sms')),
  language text not null check (language in ('de', 'en')),
  subject text,
  body text not null check (length(body) between 1 and 5000),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (workshop_id, event, channel, language)
);
create index notification_templates_updated_by_idx on public.notification_templates (updated_by);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  job_id uuid references public.jobs (id) on delete set null,
  vehicle_id uuid references public.vehicles (id) on delete set null,
  event text not null check (event in (
    'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
    'vehicle_received', 'ready_for_pickup', 'review_request',
    'campaign_hu', 'campaign_tyres', 'campaign_service')),
  dedupe_key text not null,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'failed', 'skipped', 'cancelled')),
  scheduled_for timestamptz not null default now(),
  -- Filled in by the dispatcher.
  channel text check (channel in ('email', 'sms', 'whatsapp')),
  language text check (language is null or language ~ '^[a-z]{2,3}$'),
  recipient text,
  subject text,
  body text,
  provider text,
  provider_message_id text,
  attempts integer not null default 0,
  last_error text,
  skip_reason text,
  payload jsonb not null default '{}'::jsonb,
  locked_at timestamptz,
  sent_at timestamptz,
  clicked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workshop_id, dedupe_key)
);
create index notifications_due_idx on public.notifications (scheduled_for) where status in ('queued', 'sending');
create index notifications_workshop_created_idx on public.notifications (workshop_id, created_at desc);
create index notifications_job_idx on public.notifications (job_id);
create index notifications_customer_idx on public.notifications (customer_id);
create index notifications_vehicle_idx on public.notifications (vehicle_id);

create trigger notifications_set_updated_at before update on public.notifications
  for each row execute function private.set_updated_at();

-- Machine translations of template text (never customer data) into
-- languages beyond DE/EN, keyed by a hash of the source text.
create table public.notification_translations (
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  source_hash text not null,
  language text not null check (language ~ '^[a-z]{2,3}$'),
  subject text,
  body text not null,
  model text,
  created_at timestamptz not null default now(),
  primary key (workshop_id, source_hash, language)
);

create table public.campaign_runs (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  campaign text not null check (campaign in ('hu', 'tyres', 'service')),
  trigger text not null check (trigger in ('schedule', 'manual')),
  audience integer not null default 0,
  enqueued integer not null default 0,
  triggered_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index campaign_runs_workshop_idx on public.campaign_runs (workshop_id, created_at desc);
create index campaign_runs_triggered_by_idx on public.campaign_runs (triggered_by);

-- ---------------------------------------------------------------------------
-- RLS: owner/Meister read; all writes go through the server.
-- ---------------------------------------------------------------------------

alter table public.notification_templates enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_translations enable row level security;
alter table public.campaign_runs enable row level security;

revoke all privileges on table public.notification_templates, public.notifications,
  public.notification_translations, public.campaign_runs from public, anon;
grant select on table public.notification_templates, public.notifications,
  public.notification_translations, public.campaign_runs to authenticated;

create policy deny_anon on public.notification_templates as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.notifications as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.notification_translations as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.campaign_runs as restrictive for all to anon using (false) with check (false);

create policy manager_select on public.notification_templates for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_select on public.notifications for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_select on public.notification_translations for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));
create policy manager_select on public.campaign_runs for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Job triggers
-- ---------------------------------------------------------------------------

-- Starting work implies the car is here; a moved appointment needs a new
-- confirmation from the customer.
create or replace function private.jobs_track_visit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.checked_in_at is null
    and new.status in ('in_arbeit', 'fertig', 'abgeholt')
    and old.status in ('angenommen', 'wartet_auf_teile') then
    new.checked_in_at := now();
  end if;
  if new.starts_at is distinct from old.starts_at then
    new.customer_confirmed_at := null;
  end if;
  return new;
end;
$$;

create trigger jobs_b_track_visit before update on public.jobs
  for each row execute function private.jobs_track_visit();

create or replace function private.enqueue_job_notification(
  p_job public.jobs, p_event text, p_dedupe text,
  p_at timestamptz default now(), p_payload jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, scheduled_for, payload)
  values (p_job.workshop_id, p_job.customer_id, p_job.id, p_job.vehicle_id, p_event, p_dedupe, p_at,
          p_payload || jsonb_build_object('startsAt', p_job.starts_at))
  on conflict (workshop_id, dedupe_key) do nothing;
$$;

-- 24 h before the appointment; none if the booking is closer than that
-- (the confirmation already went out).
create or replace function private.schedule_job_reminder(p_job public.jobs)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_job.starts_at - interval '24 hours' > now() then
    perform private.enqueue_job_notification(
      p_job, 'reminder',
      'reminder:' || p_job.id || ':' || extract(epoch from p_job.starts_at)::bigint,
      p_job.starts_at - interval '24 hours');
  end if;
end;
$$;

create or replace function private.jobs_enqueue_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Demo reset / bulk imports set this to stay silent.
  if coalesce(current_setting('werkplan.suppress_notifications', true), '') = 'on'
    or new.customer_id is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'storniert' and new.starts_at > now() then
      perform private.enqueue_job_notification(new, 'booking_confirmation', 'confirmation:' || new.id);
      perform private.schedule_job_reminder(new);
    end if;
    return null;
  end if;

  if new.status = 'storniert' then
    if old.status <> 'storniert' then
      update public.notifications set status = 'cancelled', skip_reason = 'job_cancelled'
      where job_id = new.id and status = 'queued'
        and event in ('booking_confirmation', 'booking_rescheduled', 'reminder');
      if new.starts_at > now() then
        perform private.enqueue_job_notification(new, 'booking_cancelled', 'cancelled:' || new.id);
      end if;
    end if;
    return null;
  end if;

  if new.starts_at is distinct from old.starts_at then
    update public.notifications set status = 'cancelled', skip_reason = 'rescheduled'
    where job_id = new.id and status = 'queued' and event = 'reminder';
    if new.starts_at > now() then
      perform private.enqueue_job_notification(
        new, 'booking_rescheduled',
        'rescheduled:' || new.id || ':' || extract(epoch from new.starts_at)::bigint,
        now(), jsonb_build_object('previousStartsAt', old.starts_at));
      perform private.schedule_job_reminder(new);
    end if;
  end if;

  if new.checked_in_at is not null and old.checked_in_at is null then
    perform private.enqueue_job_notification(new, 'vehicle_received', 'received:' || new.id);
  end if;
  if new.status = 'fertig' and old.status <> 'fertig' then
    perform private.enqueue_job_notification(new, 'ready_for_pickup', 'ready:' || new.id);
  end if;
  if new.status = 'abgeholt' and old.status <> 'abgeholt' then
    perform private.enqueue_job_notification(new, 'review_request', 'review:' || new.id, now() + interval '2 hours');
  end if;
  return null;
end;
$$;

create trigger jobs_z_enqueue_notifications after insert or update on public.jobs
  for each row execute function private.jobs_enqueue_notifications();

revoke all on function private.jobs_track_visit() from public, anon, authenticated;
revoke all on function private.enqueue_job_notification(public.jobs, text, text, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function private.schedule_job_reminder(public.jobs) from public, anon, authenticated;
revoke all on function private.jobs_enqueue_notifications() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Scheduler: pg_cron → pg_net → WerkPlan route handlers.
-- URL and secret live in Supabase Vault (scripts/set-cron-secrets.ts), not
-- in this file. Without them the jobs are no-ops.
-- ---------------------------------------------------------------------------

create or replace function private.call_werkplan(p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'werkplan_app_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'werkplan_cron_secret';
  if v_url is null or v_secret is null then
    return;
  end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || p_path,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000);
end;
$$;

-- Called every minute; only wakes the app when something is due.
create or replace function private.dispatch_due_notifications()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.notifications
    where (status = 'queued' and scheduled_for <= now())
       or (status = 'sending' and locked_at < now() - interval '10 minutes')) then
    perform private.call_werkplan('/api/internal/notifications/dispatch');
  end if;
end;
$$;

revoke all on function private.call_werkplan(text) from public, anon, authenticated;
revoke all on function private.dispatch_due_notifications() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job
where jobname in ('werkplan-notifications-dispatch', 'werkplan-campaigns', 'werkplan-notifications-retention');
select cron.schedule('werkplan-notifications-dispatch', '* * * * *', 'select private.dispatch_due_notifications()');
-- 06:30 UTC = 07:30/08:30 in Germany; sends are still held to quiet hours.
select cron.schedule('werkplan-campaigns', '30 6 * * *', $$select private.call_werkplan('/api/internal/campaigns/run')$$);
-- Message texts contain personal data: keep the log for 180 days.
select cron.schedule('werkplan-notifications-retention', '47 3 * * *',
  $$delete from public.notifications where created_at < now() - interval '180 days' and status not in ('queued', 'sending')$$);
