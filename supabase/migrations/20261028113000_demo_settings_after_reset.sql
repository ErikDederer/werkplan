-- The core demo reset rewrites workshops.settings (FAQ, policies), which
-- dropped the communication settings added in 20261028100500 – including
-- deliveryMode 'mock'. Re-apply them after every reset so the demo
-- workshop can never reach a real SMS/e-mail provider.

create or replace function demo_admin.apply_demo_communication_settings()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update workshops
  set settings = settings
    || jsonb_build_object('notifications', jsonb_build_object('deliveryMode', 'mock'))
    || jsonb_build_object('campaigns', jsonb_build_object(
         'hu', jsonb_build_object('enabled', true, 'leadDays', 30, 'channels', jsonb_build_array('email', 'sms')),
         'tyres', jsonb_build_object('enabled', true, 'springStart', '03-20', 'autumnStart', '10-05', 'windowDays', 28,
                                     'serviceSlug', 'reifenwechsel', 'channels', jsonb_build_array('email', 'sms')),
         'service', jsonb_build_object('enabled', true, 'intervalMonths', 12, 'intervalKm', 15000,
                                       'serviceSlug', 'inspektion', 'channels', jsonb_build_array('email', 'sms'))))
  where id = '11111111-1111-4111-8111-111111111111';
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
  perform demo_admin.apply_demo_communication_settings();
  perform demo_admin.seed_service_history();
  perform demo_admin.seed_communication_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;

revoke all on function demo_admin.apply_demo_communication_settings() from public, anon, authenticated;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
