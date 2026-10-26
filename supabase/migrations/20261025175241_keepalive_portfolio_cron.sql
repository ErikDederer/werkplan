create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'keepalive-portfolio';

select cron.schedule(
  'keepalive-portfolio',
  '*/10 * * * *',
  $job$
    -- 1) Lunar API на Render (будит сервис, free засыпает через 15 мин)
    select net.http_get(
      url := 'https://p2p-carsharing-api.onrender.com/api/v1/health',
      timeout_milliseconds := 60000
    );
    -- 2) Lunar Supabase (активность через API-шлюз)
    select net.http_get(
      url := 'https://gpwwgnfmilkzxxlvcgnq.supabase.co/rest/v1/',
      headers := jsonb_build_object('apikey', 'sb_publishable_ERt1A9M3VGrRs8S3cfI3bQ_DM-gm205'),
      timeout_milliseconds := 15000
    );
    -- 3) Autowerkstatt Supabase (сам себя через API-шлюз)
    select net.http_get(
      url := 'https://veukjgusjpctznaaoudn.supabase.co/rest/v1/booking_requests?select=id&limit=1',
      headers := jsonb_build_object('apikey', 'sb_publishable_AHSM0wfGcFyXXspSYfEFIw_seJsncpf'),
      timeout_milliseconds := 15000
    );
  $job$
);
