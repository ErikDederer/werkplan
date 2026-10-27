-- Split the "for all" manager policies into insert/update/delete so SELECT
-- evaluates a single permissive policy per table (Supabase perf lint 0006),
-- and index the remaining foreign keys.

do $$
declare
  t text;
  manager constant text := 'private.has_workshop_role(workshop_id, array[''owner'', ''meister'']::public.member_role[])';
begin
  foreach t in array array[
    'workshop_hours', 'workshop_closures', 'mechanics', 'mechanic_shifts', 'mechanic_absences',
    'bays', 'services', 'customers', 'vehicles', 'communication_consents', 'job_services', 'jobs'
  ] loop
    execute format('drop policy manager_write on public.%I', t);
    execute format('create policy manager_insert on public.%I for insert to authenticated with check (%s)', t, manager);
    execute format('create policy manager_delete on public.%I for delete to authenticated using (%s)', t, manager);
    if t <> 'jobs' then
      execute format('create policy manager_update on public.%I for update to authenticated using (%s) with check (%s)', t, manager, manager);
    end if;
  end loop;
end $$;

-- jobs: one UPDATE policy covering both managers and the assigned mechanic.
drop policy mechanic_update_own on public.jobs;
create policy member_update on public.jobs for update to authenticated
  using (
    private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[])
    or mechanic_id = private.current_mechanic_id(workshop_id))
  with check (
    private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[])
    or mechanic_id = private.current_mechanic_id(workshop_id));

-- job_parts has no workshop_id; same split, resolved through the parent job.
drop policy manager_write on public.job_parts;
drop policy mechanic_update_own on public.job_parts;
create policy manager_insert on public.job_parts for insert to authenticated
  with check (exists (
    select 1 from public.jobs j where j.id = job_id
      and private.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])));
create policy manager_delete on public.job_parts for delete to authenticated
  using (exists (
    select 1 from public.jobs j where j.id = job_id
      and private.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])));
create policy member_update on public.job_parts for update to authenticated
  using (exists (
    select 1 from public.jobs j where j.id = job_id
      and (private.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])
        or j.mechanic_id = private.current_mechanic_id(j.workshop_id))))
  with check (exists (
    select 1 from public.jobs j where j.id = job_id
      and (private.has_workshop_role(j.workshop_id, array['owner', 'meister']::public.member_role[])
        or j.mechanic_id = private.current_mechanic_id(j.workshop_id))));

drop policy owner_write on public.workshop_members;
create policy owner_insert on public.workshop_members for insert to authenticated
  with check (private.has_workshop_role(workshop_id, array['owner']::public.member_role[]));
create policy owner_update on public.workshop_members for update to authenticated
  using (private.has_workshop_role(workshop_id, array['owner']::public.member_role[]))
  with check (private.has_workshop_role(workshop_id, array['owner']::public.member_role[]));
create policy owner_delete on public.workshop_members for delete to authenticated
  using (private.has_workshop_role(workshop_id, array['owner']::public.member_role[]));

create index booking_requests_customer_idx on public.booking_requests (customer_id);
create index booking_requests_job_idx on public.booking_requests (job_id);
create index booking_requests_service_idx on public.booking_requests (service_id);
create index booking_requests_vehicle_idx on public.booking_requests (vehicle_id);
create index ai_audit_log_actor_idx on public.ai_audit_log (actor_user_id);
