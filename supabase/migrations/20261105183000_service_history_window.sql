-- Demo fix for phase 8: service history from recent jobs only.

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

  -- Maintenance done last week (seeded jobs) is the latest service. Only
  -- the last ten days: the older analytics history must not make every car
  -- "recently serviced" (the service campaign needs an audience).
  update vehicles v
  set last_service_date = j.date, last_service_km = coalesce(j.mileage_km, v.mileage_km)
  from (
    select distinct on (jb.vehicle_id) jb.vehicle_id, jb.date, jb.mileage_km
    from jobs jb
    where jb.workshop_id = ws and jb.status in ('fertig', 'abgeholt') and jb.service_type in ('inspektion', 'oelwechsel')
      and jb.date >= current_date - 10
    order by jb.vehicle_id, jb.date desc
  ) j
  where v.id = j.vehicle_id;
end;
$$;

revoke all on function demo_admin.seed_service_history() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
