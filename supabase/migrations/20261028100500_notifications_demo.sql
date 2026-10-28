-- Demo data for phase 3: a believable message log, consents and campaign
-- history, regenerated with every demo reset.
--
-- The existing reset function becomes reset_werkplan_demo_core(); the new
-- reset_werkplan_demo() wraps it with notification triggers silenced (a
-- reset must not "confirm" 150 freshly seeded jobs) and then seeds the
-- communication history. Callers (npm run db:seed, pg_cron) are unchanged.

alter function demo_admin.reset_werkplan_demo() rename to reset_werkplan_demo_core;

-- Demo workshop: never contact real providers, all campaigns on.
update public.workshops
set settings = settings
  || jsonb_build_object('notifications', jsonb_build_object('deliveryMode', 'mock'))
  || jsonb_build_object('campaigns', jsonb_build_object(
       'hu', jsonb_build_object('enabled', true, 'leadDays', 30, 'channels', jsonb_build_array('email', 'sms')),
       'tyres', jsonb_build_object('enabled', true, 'springStart', '03-20', 'autumnStart', '10-05', 'windowDays', 28,
                                   'serviceSlug', 'reifenwechsel', 'channels', jsonb_build_array('email', 'sms')),
       'service', jsonb_build_object('enabled', true, 'intervalMonths', 12, 'intervalKm', 15000,
                                     'serviceSlug', 'inspektion', 'channels', jsonb_build_array('email', 'sms'))))
where id = '11111111-1111-4111-8111-111111111111';

-- Short texts in the shape of the built-in templates (lib/notifications/templates.ts).
create or replace function demo_admin.demo_message(
  p_event text, p_channel text, p_lang text, p_customer text, p_workshop text, p_phone text,
  p_starts timestamptz, p_tz text, p_vehicle text, p_plate text, p_service text)
returns table (subject text, body text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text := to_char(p_starts at time zone p_tz, 'DD.MM.YYYY');
  t text := to_char(p_starts at time zone p_tz, 'HH24:MI');
  link text := 'https://werkplan.vercel.app/t/beispiel';
  book text := 'https://autowerkstatt-online-buchung.vercel.app/termin';
  de boolean := p_lang = 'de';
begin
  if p_channel = 'email' then
    subject := case p_event
      when 'booking_confirmation' then case when de then format('Terminbestätigung: %s um %s Uhr', d, t) else format('Appointment confirmed: %s at %s', d, t) end
      when 'reminder' then case when de then format('Erinnerung: Ihr Termin morgen um %s Uhr', t) else format('Reminder: your appointment tomorrow at %s', t) end
      when 'booking_cancelled' then case when de then format('Ihr Termin am %s wurde storniert', d) else format('Your appointment on %s has been cancelled', d) end
      when 'vehicle_received' then case when de then format('Ihr %s ist bei uns', p_vehicle) else format('Your %s has arrived', p_vehicle) end
      when 'ready_for_pickup' then case when de then format('Ihr %s ist abholbereit', p_vehicle) else format('Your %s is ready for pickup', p_vehicle) end
      when 'review_request' then case when de then 'Wie zufrieden waren Sie mit uns?' else 'How satisfied were you with us?' end
      when 'campaign_hu' then case when de then format('HU/AU für Ihren %s bald fällig', p_vehicle) else format('MOT (HU/AU) for your %s due soon', p_vehicle) end
      when 'campaign_tyres' then case when de then 'Zeit für die Winterreifen' else 'Time for your winter tyres' end
    end;
    body := case when de then format('Guten Tag %s,', p_customer) else format('Hello %s,', p_customer) end || E'\n\n' || case p_event
      when 'booking_confirmation' then case when de
        then format(E'vielen Dank für Ihre Buchung. Wir haben folgenden Termin für Sie reserviert:\n\n%s\n%s um %s Uhr\nFahrzeug: %s (%s)\n\nTermin bestätigen, verschieben oder absagen:\n%s', p_service, d, t, p_vehicle, p_plate, link)
        else format(E'thank you for your booking. We have reserved the following appointment for you:\n\n%s\n%s at %s\nVehicle: %s (%s)\n\nConfirm, reschedule or cancel:\n%s', p_service, d, t, p_vehicle, p_plate, link) end
      when 'reminder' then case when de
        then format(E'wir erinnern Sie an Ihren Termin morgen:\n\n%s\n%s um %s Uhr\n\nBitte bestätigen Sie kurz, ob es dabei bleibt:\n%s', p_service, d, t, link)
        else format(E'this is a reminder of your appointment tomorrow:\n\n%s\n%s at %s\n\nPlease confirm that you''re coming:\n%s', p_service, d, t, link) end
      when 'booking_cancelled' then case when de
        then format(E'Ihr Termin am %s um %s Uhr (%s) wurde storniert.\n\nNeuer Termin: %s', d, t, p_service, book)
        else format(E'your appointment on %s at %s (%s) has been cancelled.\n\nBook again: %s', d, t, p_service, book) end
      when 'vehicle_received' then case when de
        then format(E'wir haben Ihren %s (%s) angenommen und kümmern uns jetzt um: %s.\n\nSobald alles fertig ist, melden wir uns wieder.', p_vehicle, p_plate, p_service)
        else format(E'we have received your %s (%s) and are now taking care of: %s.\n\nWe''ll let you know as soon as everything is done.', p_vehicle, p_plate, p_service) end
      when 'ready_for_pickup' then case when de
        then format('gute Nachrichten: Ihr %s (%s) ist fertig und kann während unserer Öffnungszeiten abgeholt werden.', p_vehicle, p_plate)
        else format('good news: your %s (%s) is ready and can be picked up during our opening hours.', p_vehicle, p_plate) end
      when 'review_request' then case when de
        then format(E'vielen Dank, dass Sie Ihren %s zu uns gebracht haben. Über eine kurze Bewertung bei Google freuen wir uns sehr:\n\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle)
        else format(E'thank you for bringing your %s to us. We''d appreciate a short Google review:\n\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle) end
      when 'campaign_hu' then case when de
        then format(E'laut unseren Unterlagen ist die Hauptuntersuchung (HU/AU) für Ihren %s (%s) bald fällig. Der Prüfingenieur ist bei uns direkt im Haus.\n\nTermin buchen:\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle, p_plate)
        else format(E'according to our records, the general inspection (HU/AU) for your %s (%s) is due soon.\n\nBook:\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle, p_plate) end
      when 'campaign_tyres' then case when de
        then format(E'der erste Frost kommt bestimmt – Zeit, die Winterreifen auf Ihren %s zu montieren.\n\nJetzt Termin sichern:\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle)
        else format(E'the first frost is on its way – time to fit the winter tyres on your %s.\n\nBook now:\nhttps://werkplan.vercel.app/r/beispiel', p_vehicle) end
    end || E'\n\n' || case when de then format('Ihr Team von %s', p_workshop) else format('Your team at %s', p_workshop) end;
  else
    subject := null;
    body := p_workshop || ': ' || case p_event
      when 'booking_confirmation' then case when de then format('Ihr Termin am %s um %s Uhr (%s) ist bestätigt. Verwalten: %s', d, t, p_service, link) else format('Your appointment on %s at %s (%s) is confirmed. Manage: %s', d, t, p_service, link) end
      when 'reminder' then case when de then format('Erinnerung an Ihren Termin morgen, %s, %s Uhr. Bestätigen, verschieben oder absagen: %s', d, t, link) else format('Reminder of your appointment tomorrow, %s, %s. Confirm, reschedule or cancel: %s', d, t, link) end
      when 'booking_cancelled' then case when de then format('Ihr Termin am %s um %s Uhr wurde storniert.', d, t) else format('Your appointment on %s at %s has been cancelled.', d, t) end
      when 'vehicle_received' then case when de then format('Ihr %s (%s) ist bei uns angekommen. Wir melden uns, sobald er fertig ist.', p_vehicle, p_plate) else format('Your %s (%s) has arrived. We''ll let you know when it''s ready.', p_vehicle, p_plate) end
      when 'ready_for_pickup' then case when de then format('Ihr %s (%s) ist fertig und kann abgeholt werden. Bis gleich!', p_vehicle, p_plate) else format('Your %s (%s) is ready for pickup. See you soon!', p_vehicle, p_plate) end
      when 'review_request' then case when de then 'Danke für Ihren Besuch! Über eine kurze Google-Bewertung freuen wir uns sehr: https://werkplan.vercel.app/r/beispiel' else 'Thank you for your visit! We''d appreciate a short Google review: https://werkplan.vercel.app/r/beispiel' end
      when 'campaign_hu' then case when de then format('Die HU für Ihren %s (%s) ist bald fällig. Termin buchen: https://werkplan.vercel.app/r/beispiel', p_vehicle, p_plate) else format('The MOT (HU) for your %s (%s) is due soon. Book: https://werkplan.vercel.app/r/beispiel', p_vehicle, p_plate) end
      when 'campaign_tyres' then case when de then format('Zeit für die Winterreifen! Jetzt Termin für Ihren %s sichern: https://werkplan.vercel.app/r/beispiel', p_vehicle) else format('Time for winter tyres! Book an appointment for your %s: https://werkplan.vercel.app/r/beispiel', p_vehicle) end
    end;
    if p_event like 'campaign_%' then
      body := body || E'\n' || case when de then 'Abmelden' else 'Unsubscribe' end || ': https://werkplan.vercel.app/u/beispiel';
    end if;
  end if;
  return next;
end;
$$;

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
  update jobs set created_at = least(now() - interval '1 hour', starts_at - make_interval(hours => 26 + floor(random() * 240)::int))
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
  perform demo_admin.seed_communication_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;

revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;
revoke all on function demo_admin.reset_werkplan_demo_core() from public, anon, authenticated;
revoke all on function demo_admin.seed_communication_demo() from public, anon, authenticated;
revoke all on function demo_admin.demo_message(text, text, text, text, text, text, timestamptz, text, text, text, text) from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
