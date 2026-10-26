-- Shared fixed-window rate limiting for public endpoints (website booking
-- API now, AI chat later). Serverless instances don't share memory, so the
-- counter lives in Postgres. Lives in the non-exposed private schema; only
-- the server's privileged connection calls it.

create table private.rate_limit_buckets (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null
);

alter table private.rate_limit_buckets enable row level security;
revoke all on table private.rate_limit_buckets from public, anon, authenticated;

-- Counts one hit for `p_bucket` and returns the hits in the current window
-- (atomic upsert, safe under concurrency).
create or replace function private.rate_limit_hit(p_bucket text, p_window_seconds integer)
returns integer
language sql
set search_path = ''
as $$
  insert into private.rate_limit_buckets as b (bucket, window_start, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update set
    hits = case when b.window_start < now() - make_interval(secs => p_window_seconds) then 1 else b.hits + 1 end,
    window_start = case when b.window_start < now() - make_interval(secs => p_window_seconds) then now() else b.window_start end
  returning hits;
$$;

revoke all on function private.rate_limit_hit(text, integer) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'rate-limit-cleanup';
select cron.schedule('rate-limit-cleanup', '17 3 * * *',
  $$delete from private.rate_limit_buckets where window_start < now() - interval '1 day'$$);
