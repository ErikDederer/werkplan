-- Phase 7: fewer no-shows – deposits (Stripe, mock in the demo),
-- cancellation policy, no-show tracking per customer.
--
-- Deposit rules live in the database so that every cancellation path
-- (customer link, dashboard, mobile app via RLS) treats the money the same:
-- cancelled in time → refund due, late or no-show → forfeited, unpaid →
-- cancelled. The actual Stripe refund is executed by WerkPlan
-- (/api/internal/deposits/run, pg_cron) through the payment adapter.

alter table public.services add column deposit_cents integer check (deposit_cents is null or deposit_cents >= 0);

-- Set when staff mark a past appointment as "nicht erschienen" (status
-- becomes 'storniert'); analytics tell no-shows from cancellations by this.
alter table public.jobs add column no_show_at timestamptz;

create table public.deposits (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  job_id uuid not null unique references public.jobs (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete set null,
  amount_cents integer not null check (amount_cents > 0),
  reason text not null default 'service' check (reason in ('service', 'no_show_history')),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'refund_pending', 'refunded', 'forfeited', 'cancelled')),
  provider text check (provider in ('stripe', 'mock')),
  checkout_session_id text,
  payment_ref text,
  paid_at timestamptz,
  refunded_at timestamptz,
  forfeited_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index deposits_workshop_idx on public.deposits (workshop_id, created_at desc);
create index deposits_customer_idx on public.deposits (customer_id);
create index deposits_refund_idx on public.deposits (status) where status = 'refund_pending';
create unique index deposits_checkout_idx on public.deposits (checkout_session_id) where checkout_session_id is not null;

create trigger deposits_set_updated_at before update on public.deposits
  for each row execute function private.set_updated_at();

alter table public.deposits enable row level security;
revoke all privileges on table public.deposits from public, anon;
grant select on table public.deposits to authenticated;
create policy deny_anon on public.deposits as restrictive for all to anon using (false) with check (false);
create policy member_select on public.deposits for select to authenticated
  using (private.is_workshop_member(workshop_id));

-- ---------------------------------------------------------------------------
-- Job triggers: no-show counter and deposit outcome on cancellation.
-- ---------------------------------------------------------------------------

create or replace function private.jobs_track_no_show()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hours int;
begin
  if new.customer_id is not null and (new.no_show_at is null) <> (old.no_show_at is null) then
    update public.customers
    set no_show_count = greatest(0, no_show_count + case when new.no_show_at is not null then 1 else -1 end)
    where id = new.customer_id;
  end if;

  if new.status = 'storniert' and old.status <> 'storniert' then
    select coalesce((w.settings -> 'cancellationPolicy' ->> 'freeCancellationHours')::int, 24)
    into v_hours from public.workshops w where w.id = new.workshop_id;
    update public.deposits d set
      status = case
        when d.status = 'pending' then 'cancelled'
        when new.no_show_at is null and new.starts_at - now() >= make_interval(hours => v_hours) then 'refund_pending'
        else 'forfeited' end,
      forfeited_at = case
        when d.status = 'paid' and not (new.no_show_at is null and new.starts_at - now() >= make_interval(hours => v_hours))
        then now() end
    where d.job_id = new.id and d.status in ('pending', 'paid');
  end if;
  -- Undoing a no-show (back from storniert) restores a forfeited deposit.
  if old.no_show_at is not null and new.no_show_at is null then
    update public.deposits set status = 'paid', forfeited_at = null where job_id = new.id and status = 'forfeited';
  end if;
  return null;
end;
$$;
revoke all on function private.jobs_track_no_show() from public, anon, authenticated;

create trigger jobs_y_track_no_show after update on public.jobs
  for each row execute function private.jobs_track_no_show();

-- Mechanics must not mark no-shows (guard covers managers' fields only).
create or replace function private.jobs_guard_no_show()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.no_show_at is distinct from old.no_show_at
    and (select auth.uid()) is not null
    and not private.has_workshop_role(old.workshop_id, array['owner', 'meister']::public.member_role[]) then
    raise exception 'Nur Meister dürfen Nichterscheinen markieren.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.jobs_guard_no_show() from public, anon, authenticated;
create trigger jobs_a_guard_no_show before update on public.jobs
  for each row execute function private.jobs_guard_no_show();

-- Outbox: payment link for the deposit.
alter table public.notifications drop constraint notifications_event_check;
alter table public.notifications add constraint notifications_event_check check (event in (
  'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
  'vehicle_received', 'ready_for_pickup', 'review_request',
  'campaign_hu', 'campaign_tyres', 'campaign_service',
  'approval_request', 'phone_chat_link', 'deposit_request'));

-- Refunds every 10 minutes (only wakes WerkPlan if something is due).
create or replace function private.run_due_refunds()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.deposits where status = 'refund_pending') then
    perform private.call_werkplan('/api/internal/deposits/run');
  end if;
end;
$$;
revoke all on function private.run_due_refunds() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'werkplan-deposit-refunds';
select cron.schedule('werkplan-deposit-refunds', '*/10 * * * *', 'select private.run_due_refunds()');

-- ---------------------------------------------------------------------------
-- Demo: deposits on long jobs, no-shows, paid/pending/forfeited deposits.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_deposits_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_tz text;
  v_today date;
  v record;
  i int := 0;
begin
  select timezone into v_tz from workshops where id = ws;
  v_today := (now() at time zone v_tz)::date;

  update services set deposit_cents = case slug
    when 'zahnriemen' then 10000 when 'stossdaempfer' then 5000 when 'bremsen-komplett' then 5000 else null end
  where workshop_id = ws;

  update workshops set settings = settings || jsonb_build_object('deposits', jsonb_build_object(
    'mode', 'mock', 'noShowThreshold', 2, 'noShowDepositCents', 3000, 'payWithinHours', 48))
  where id = ws;

  -- No-shows: two regulars with repeated no-shows, a few one-offs (past jobs, not checked in).
  for v in
    select j.id, j.customer_id, c.name from jobs j join customers c on c.id = j.customer_id
    where j.workshop_id = ws and j.date between v_today - 7 and v_today - 1
      and j.status in ('abgeholt', 'fertig') and c.name in ('Sergej Wagner', 'Lea Hartmann', 'Nicole Sander', 'Dragan Petrović')
    order by j.starts_at
  loop
    i := i + 1;
    exit when i > 6;
    update jobs set status = 'storniert', no_show_at = starts_at + interval '30 minutes', checked_in_at = null,
      notes = concat_ws(E'\n', notes, '[Nicht erschienen] Kunde ist nicht gekommen.')
    where id = v.id;
  end loop;
  -- History before the visible window so the regulars show "2×".
  update customers set no_show_count = no_show_count + 1 where workshop_id = ws and name in ('Sergej Wagner', 'Lea Hartmann');

  -- Deposits on upcoming long jobs.
  insert into deposits (workshop_id, job_id, customer_id, amount_cents, status, provider, paid_at, created_at)
  select j.workshop_id, j.id, j.customer_id, s.deposit_cents,
    case when row_number() over (order by j.starts_at) % 3 = 0 then 'pending' else 'paid' end,
    'mock',
    case when row_number() over (order by j.starts_at) % 3 = 0 then null else j.created_at + interval '20 minutes' end,
    j.created_at
  from jobs j
  join job_services js on js.job_id = j.id
  join services s on s.id = js.service_id
  where j.workshop_id = ws and j.starts_at > now() and j.status <> 'storniert' and s.deposit_cents is not null
    and j.customer_id is not null
  on conflict (job_id) do nothing;
  -- A forfeited deposit on one of the no-shows.
  insert into deposits (workshop_id, job_id, customer_id, amount_cents, reason, status, provider, paid_at, forfeited_at, created_at)
  select j.workshop_id, j.id, j.customer_id, 3000, 'no_show_history', 'forfeited', 'mock', j.starts_at - interval '3 days', j.no_show_at, j.starts_at - interval '4 days'
  from jobs j where j.workshop_id = ws and j.no_show_at is not null
  order by j.starts_at desc limit 1
  on conflict (job_id) do nothing;
end;
$$;
revoke all on function demo_admin.seed_deposits_demo() from public, anon, authenticated;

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
  perform demo_admin.seed_phone_demo();
  perform demo_admin.seed_deposits_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
