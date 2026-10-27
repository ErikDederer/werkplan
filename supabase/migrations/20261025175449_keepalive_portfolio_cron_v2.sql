create or replace function public.keepalive()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon;

select cron.unschedule(jobid) from cron.job where jobname = 'keepalive-portfolio';

select cron.schedule(
  'keepalive-portfolio',
  '*/10 * * * *',
  $job$
    -- Lunar API на Render: будит сервис, /health сам проверяет Lunar-базу
    select net.http_get(
      url := 'https://p2p-carsharing-api.onrender.com/api/v1/health',
      timeout_milliseconds := 60000
    );
    -- Autowerkstatt Supabase: запрос через API-шлюз, чтобы проект не ставился на паузу
    select net.http_post(
      url := 'https://veukjgusjpctznaaoudn.supabase.co/rest/v1/rpc/keepalive',
      headers := jsonb_build_object('apikey', 'sb_publishable_AHSM0wfGcFyXXspSYfEFIw_seJsncpf', 'Content-Type', 'application/json'),
      body := '{}'::jsonb,
      timeout_milliseconds := 15000
    );
  $job$
);
