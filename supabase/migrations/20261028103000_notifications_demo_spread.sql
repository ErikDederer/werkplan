-- Demo seed fix: bookings of upcoming jobs were all stamped "an hour ago",
-- so the message log showed a burst of confirmations at one time. Spread
-- them over the last five days instead.

create or replace function demo_admin.seed_communication_demo()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  w record;
  c record;
  j record;
  v record;
  v_channel text;
  v_at timestamptz;
  v_msg record;
  v_count int := 0;
  v_run uuid;
  v_season_start date;
begin
  perform setseed(0.1717);
  select * into w from workshops where id = ws;

  -- Bookings happened over the days before each appointment, not at reset time.
  -- Spread over the last days; never later than 26 h before the appointment.
  update jobs set created_at = least(
      now() - make_interval(mins => 30 + floor(random() * 7200)::int),
      starts_at - make_interval(hours => 26 + floor(random() * 240)::int))
  where workshop_id = ws;
  update jobs set checked_in_at = starts_at - interval '10 minutes'
  where workshop_id = ws and status in ('in_arbeit', 'fertig', 'abgeholt');

  -- More opt-ins than the core seed: SMS reminders for about half, a few
  -- WhatsApp users, e-mail newsletter for some.
  for c in select * from customers where workshop_id = ws order by name loop
    if c.phone is not null and random() < 0.55 then
      insert into communication_consents (workshop_id, customer_id, channel, purpose, granted_at, source, consent_version)
      values (ws, c.id, 'sms', 'transactional', c.created_at - interval '40 days', 'website', 'de-2026-10');
    end if;
    if c.phone is not null and random() < 0.15 then
      insert into communication_consents (workshop_id, customer_id, channel, purpose, granted_at, source, consent_version)
      values (ws, c.id, 'whatsapp', 'transactional', c.created_at - interval '35 days', 'ai_chat', 'de-2026-10');
    end if;
    if c.email is not null and random() < 0.45 then
      insert into communication_consents (workshop_id, customer_id, channel, purpose, granted_at, source, consent_version)
      values (ws, c.id, 'email', 'marketing', c.created_at - interval '60 days', 'website', 'de-2026-10');
    end if;
  end loop;

  -- Message history for past and today's jobs (customers writing DE/EN;
  -- the other languages show up live, translated, from the queued reminders).
  for j in
    select jb.*, cu.preferred_language as lang, cu.email as c_email,
           exists (select 1 from communication_consents cc where cc.customer_id = cu.id and cc.channel = 'sms'
                   and cc.purpose = 'transactional' and cc.revoked_at is null) as sms_ok
    from jobs jb join customers cu on cu.id = jb.customer_id
    where jb.workshop_id = ws and cu.preferred_language in ('de', 'en')
  loop
    -- Confirmation: e-mail if known, otherwise SMS with opt-in.
    v_channel := case when j.c_email is not null then 'email' when j.sms_ok then 'sms' end;
    v_at := j.created_at + interval '1 minute';
    if v_channel is null then
      insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, skip_reason, payload, created_at)
      values (ws, j.customer_id, j.id, j.vehicle_id, 'booking_confirmation', 'confirmation:' || j.id, 'skipped', v_at, 'no_consent',
              jsonb_build_object('startsAt', j.starts_at), v_at);
    else
      select * into v_msg from demo_admin.demo_message('booking_confirmation', v_channel, j.lang, j.customer_name, w.name, w.phone,
                                                       j.starts_at, w.timezone, j.vehicle_make || ' ' || j.vehicle_model, j.license_plate, j.service_label);
      insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                                 recipient, subject, body, provider, provider_message_id, attempts, sent_at, payload, created_at)
      values (ws, j.customer_id, j.id, j.vehicle_id, 'booking_confirmation', 'confirmation:' || j.id, 'sent', v_at, v_channel, j.lang,
              case when v_channel = 'email' then j.c_email else j.customer_phone end, v_msg.subject, v_msg.body, 'mock',
              'mock-' || gen_random_uuid(), 1, v_at, jsonb_build_object('startsAt', j.starts_at), v_at);
    end if;
    v_count := v_count + 1;

    continue when j.status = 'storniert' and j.starts_at > now();

    -- Reminder 24 h before (past or already due today).
    if j.starts_at - interval '24 hours' > j.created_at and j.starts_at - interval '24 hours' <= now() and j.status <> 'storniert' then
      v_channel := case when j.sms_ok then 'sms' when j.c_email is not null then 'email' end;
      v_at := j.starts_at - interval '24 hours';
      if v_channel is not null then
        select * into v_msg from demo_admin.demo_message('reminder', v_channel, j.lang, j.customer_name, w.name, w.phone,
                                                         j.starts_at, w.timezone, j.vehicle_make || ' ' || j.vehicle_model, j.license_plate, j.service_label);
        insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                                   recipient, subject, body, provider, provider_message_id, attempts, sent_at, payload, created_at)
        values (ws, j.customer_id, j.id, j.vehicle_id, 'reminder', 'reminder:' || j.id || ':' || extract(epoch from j.starts_at)::bigint,
                'sent', v_at, v_channel, j.lang, case when v_channel = 'email' then j.c_email else j.customer_phone end,
                v_msg.subject, v_msg.body, 'mock', 'mock-' || gen_random_uuid(), 1, v_at, jsonb_build_object('startsAt', j.starts_at), v_at - interval '2 days');
        -- Most customers tap "bestätigen".
        if random() < 0.7 then
          update jobs set customer_confirmed_at = v_at + make_interval(mins => 5 + floor(random() * 300)::int) where id = j.id;
        end if;
        v_count := v_count + 1;
      end if;
    end if;

    if j.status = 'storniert' then
      v_channel := case when j.c_email is not null then 'email' when j.sms_ok then 'sms' end;
      continue when v_channel is null;
      v_at := least(j.starts_at - interval '20 hours', now() - interval '1 day');
      select * into v_msg from demo_admin.demo_message('booking_cancelled', v_channel, j.lang, j.customer_name, w.name, w.phone,
                                                       j.starts_at, w.timezone, j.vehicle_make || ' ' || j.vehicle_model, j.license_plate, j.service_label);
      insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                                 recipient, subject, body, provider, provider_message_id, attempts, sent_at, payload, created_at)
      values (ws, j.customer_id, j.id, j.vehicle_id, 'booking_cancelled', 'cancelled:' || j.id, 'sent', v_at, v_channel, j.lang,
              case when v_channel = 'email' then j.c_email else j.customer_phone end, v_msg.subject, v_msg.body, 'mock',
              'mock-' || gen_random_uuid(), 1, v_at, jsonb_build_object('startsAt', j.starts_at), v_at);
      v_count := v_count + 1;
      continue;
    end if;

    -- Status messages along the job.
    for v in
      select * from (values
        ('vehicle_received', 'received:', j.starts_at + interval '5 minutes', j.status in ('in_arbeit', 'fertig', 'abgeholt')),
        ('ready_for_pickup', 'ready:', j.ends_at, j.status in ('fertig', 'abgeholt') and j.ends_at <= now()),
        ('review_request', 'review:', j.ends_at + interval '2 hours', j.status = 'abgeholt' and j.ends_at + interval '2 hours' <= now())
      ) as e(event, prefix, at, applies)
    loop
      continue when not v.applies;
      v_channel := case
        when v.event = 'review_request' then case when j.c_email is not null then 'email' when j.sms_ok then 'sms' end
        else case when j.sms_ok then 'sms' when j.c_email is not null then 'email' end end;
      if v_channel is null then
        insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, skip_reason, payload, created_at)
        values (ws, j.customer_id, j.id, j.vehicle_id, v.event, v.prefix || j.id, 'skipped', v.at, 'no_consent', jsonb_build_object('startsAt', j.starts_at), v.at);
      else
        select * into v_msg from demo_admin.demo_message(v.event, v_channel, j.lang, j.customer_name, w.name, w.phone,
                                                         j.starts_at, w.timezone, j.vehicle_make || ' ' || j.vehicle_model, j.license_plate, j.service_label);
        insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                                   recipient, subject, body, provider, provider_message_id, attempts, sent_at, clicked_at, payload, created_at)
        values (ws, j.customer_id, j.id, j.vehicle_id, v.event, v.prefix || j.id, 'sent', v.at, v_channel, j.lang,
                case when v_channel = 'email' then j.c_email else j.customer_phone end, v_msg.subject, v_msg.body, 'mock',
                'mock-' || gen_random_uuid(), 1, v.at,
                case when v.event = 'review_request' and random() < 0.4 then v.at + make_interval(mins => 20 + floor(random() * 600)::int) end,
                jsonb_build_object('startsAt', j.starts_at), v.at);
      end if;
      v_count := v_count + 1;
    end loop;
  end loop;

  -- Upcoming jobs (all languages): confirmation already out, reminder queued
  -- for the dispatcher – these go out live (and translated) after a reset.
  for j in
    select jb.* from jobs jb
    where jb.workshop_id = ws and jb.customer_id is not null and jb.status <> 'storniert'
      and jb.starts_at - interval '24 hours' > now()
  loop
    insert into notifications (workshop_id, customer_id, job_id, vehicle_id, event, dedupe_key, status, scheduled_for, payload, created_at)
    values (ws, j.customer_id, j.id, j.vehicle_id, 'reminder', 'reminder:' || j.id || ':' || extract(epoch from j.starts_at)::bigint,
            'queued', j.starts_at - interval '24 hours', jsonb_build_object('startsAt', j.starts_at), j.created_at)
    on conflict (workshop_id, dedupe_key) do nothing;
    v_count := v_count + 1;
  end loop;

  -- Campaign history: HU reminders 12 days ago, winter tyres when the
  -- autumn window opened.
  insert into campaign_runs (workshop_id, campaign, trigger, audience, enqueued, created_at)
  values (ws, 'hu', 'schedule', 0, 0, now() - interval '12 days') returning id into v_run;
  for v in
    select ve.*, cu.name as c_name, cu.email as c_email, cu.phone as c_phone, cu.preferred_language as lang,
           (select cc.channel from communication_consents cc
            where cc.customer_id = cu.id and cc.purpose = 'marketing' and cc.revoked_at is null
            order by case cc.channel when 'email' then 1 else 2 end limit 1) as m_channel
    from vehicles ve join customers cu on cu.id = ve.customer_id
    where ve.workshop_id = ws and ve.next_hu_date between current_date - 12 and current_date + 18
      and cu.preferred_language in ('de', 'en')
  loop
    continue when v.m_channel is null;
    v_at := now() - interval '12 days' + interval '2 minutes';
    select * into v_msg from demo_admin.demo_message('campaign_hu', v.m_channel, v.lang, v.c_name, w.name, w.phone,
                                                     now(), w.timezone, v.make || ' ' || v.model, v.license_plate, '');
    insert into notifications (workshop_id, customer_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                               recipient, subject, body, provider, provider_message_id, attempts, sent_at, clicked_at, payload, created_at)
    values (ws, v.customer_id, v.id, 'campaign_hu', 'hu:' || v.id || ':' || v.next_hu_date, 'sent', v_at, v.m_channel, v.lang,
            case when v.m_channel = 'email' then v.c_email else v.c_phone end, v_msg.subject, v_msg.body, 'mock',
            'mock-' || gen_random_uuid(), 1, v_at,
            case when random() < 0.45 then v_at + make_interval(hours => 1 + floor(random() * 48)::int) end,
            jsonb_build_object('huDate', v.next_hu_date, 'serviceSlug', 'hu-au', 'campaignRunId', v_run), v_at);
    update campaign_runs set audience = audience + 1, enqueued = enqueued + 1 where id = v_run;
    v_count := v_count + 1;
  end loop;

  v_season_start := make_date(extract(year from current_date)::int, 10, 5);
  if current_date between v_season_start and v_season_start + 28 then
    insert into campaign_runs (workshop_id, campaign, trigger, audience, enqueued, created_at)
    values (ws, 'tyres', 'schedule', 0, 0, v_season_start + time '06:30') returning id into v_run;
    for c in
      select distinct on (cu.id) cu.*, ve.id as vehicle_id, ve.make, ve.model,
             (select cc.channel from communication_consents cc
              where cc.customer_id = cu.id and cc.purpose = 'marketing' and cc.revoked_at is null
              order by case cc.channel when 'email' then 1 else 2 end limit 1) as m_channel
      from customers cu join vehicles ve on ve.customer_id = cu.id
      where cu.workshop_id = ws and cu.preferred_language in ('de', 'en')
      order by cu.id, ve.created_at
    loop
      continue when c.m_channel is null;
      v_at := v_season_start + time '08:00' + make_interval(mins => floor(random() * 30)::int);
      select * into v_msg from demo_admin.demo_message('campaign_tyres', c.m_channel, c.preferred_language, c.name, w.name, w.phone,
                                                       now(), w.timezone, c.make || ' ' || c.model, '', '');
      insert into notifications (workshop_id, customer_id, vehicle_id, event, dedupe_key, status, scheduled_for, channel, language,
                                 recipient, subject, body, provider, provider_message_id, attempts, sent_at, clicked_at, payload, created_at)
      values (ws, c.id, c.vehicle_id, 'campaign_tyres', 'tyres:' || c.id || ':' || extract(year from current_date) || '-autumn',
              'sent', v_at, c.m_channel, c.preferred_language,
              case when c.m_channel = 'email' then c.email else c.phone end, v_msg.subject, v_msg.body, 'mock',
              'mock-' || gen_random_uuid(), 1, v_at,
              case when random() < 0.35 then v_at + make_interval(hours => 1 + floor(random() * 72)::int) end,
              jsonb_build_object('season', 'autumn', 'serviceSlug', 'reifenwechsel', 'campaignRunId', v_run), v_at);
      update campaign_runs set audience = audience + 1, enqueued = enqueued + 1 where id = v_run;
      v_count := v_count + 1;
    end loop;
  end if;

  return v_count;
end;
$$;

select * from demo_admin.reset_werkplan_demo();
