-- Keep the RLS helpers and the security-definer trigger function out of the
-- PostgREST-exposed public schema so they can't be called via /rest/v1/rpc.
-- Policies and triggers reference functions by OID, so moving them doesn't
-- require recreating either. authenticated still needs USAGE + EXECUTE
-- because policies are evaluated as the calling role.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.is_workshop_member(uuid) set schema private;
alter function public.has_workshop_role(uuid, public.member_role[]) set schema private;
alter function public.current_mechanic_id(uuid) set schema private;
alter function public.jobs_guard_member_update() set schema private;
alter function public.jobs_sync_schedule() set schema private;
alter function public.set_updated_at() set schema private;

-- The guard calls has_workshop_role by name; recreate it against the new schema.
create or replace function private.jobs_guard_member_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or private.has_workshop_role(old.workshop_id, array['owner', 'meister']::public.member_role[]) then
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

revoke all on function private.jobs_guard_member_update() from public, anon, authenticated;
revoke all on function private.jobs_sync_schedule() from public, anon, authenticated;
revoke all on function private.set_updated_at() from public, anon, authenticated;
