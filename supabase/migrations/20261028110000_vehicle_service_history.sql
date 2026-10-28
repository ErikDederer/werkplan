-- Service history on the vehicle ("Serviceheft"): date and mileage of the
-- last maintenance. The service campaign (phase 3) decides by these, and
-- finishing a maintenance job keeps them current.

alter table public.vehicles add column last_service_date date;
alter table public.vehicles add column last_service_km integer check (last_service_km is null or last_service_km >= 0);

-- A finished maintenance job (Inspektion, Ölwechsel) updates the vehicle.
create or replace function private.jobs_record_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.vehicle_id is null or new.status <> 'fertig' or old.status = 'fertig' then
    return null;
  end if;
  if exists (
    select 1 from public.job_services js join public.services s on s.id = js.service_id
    where js.job_id = new.id and s.slug in ('inspektion', 'oelwechsel')) then
    update public.vehicles v
    set last_service_date = greatest(coalesce(v.last_service_date, new.date), new.date),
        last_service_km = coalesce(new.mileage_km, v.mileage_km, v.last_service_km),
        mileage_km = greatest(coalesce(v.mileage_km, 0), coalesce(new.mileage_km, 0))
    where v.id = new.vehicle_id;
  end if;
  return null;
end;
$$;

create trigger jobs_y_record_service after update of status on public.jobs
  for each row execute function private.jobs_record_service();

revoke all on function private.jobs_record_service() from public, anon, authenticated;

-- Demo: plausible last services 5–15 months ago, a few unknown.
create or replace function demo_admin.seed_service_history()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
begin
  perform setseed(0.2323);
  update vehicles v
  set last_service_date = current_date - make_interval(days => 150 + floor(random() * 300)::int)::interval,
      last_service_km = greatest(0, coalesce(v.mileage_km, 60000) - (4000 + floor(random() * 13000)::int))
  where v.workshop_id = ws and random() < 0.85;

  -- Maintenance done last week (seeded jobs) is the latest service.
  update vehicles v
  set last_service_date = j.date, last_service_km = coalesce(j.mileage_km, v.mileage_km)
  from (
    select distinct on (jb.vehicle_id) jb.vehicle_id, jb.date, jb.mileage_km
    from jobs jb
    where jb.workshop_id = ws and jb.status in ('fertig', 'abgeholt') and jb.service_type in ('inspektion', 'oelwechsel')
    order by jb.vehicle_id, jb.date desc
  ) j
  where v.id = j.vehicle_id;
end;
$$;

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
  perform demo_admin.seed_service_history();
  perform demo_admin.seed_communication_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;

revoke all on function demo_admin.seed_service_history() from public, anon, authenticated;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
