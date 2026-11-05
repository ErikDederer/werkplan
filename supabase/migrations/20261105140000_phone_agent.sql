-- Phase 6: AI phone agent.
--
-- A call is an ai_conversations row with channel 'phone' (same transcript,
-- summary and handoff handling as the chat) plus a phone_calls row with
-- the telephony facts: provider call id, numbers, outcome, duration.
-- Voice providers (Twilio, mock simulator) sit behind an adapter in
-- lib/phone; both run the same flow.

create table public.phone_calls (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  conversation_id uuid references public.ai_conversations (id) on delete set null,
  provider text not null check (provider in ('twilio', 'mock')),
  provider_call_id text not null,
  from_number text,
  to_number text,
  language text check (language is null or language ~ '^[a-z]{2,3}$'),
  status text not null default 'active' check (status in ('active', 'completed', 'transferred', 'failed')),
  outcome text check (outcome in ('booked', 'rescheduled', 'message', 'transferred', 'info', 'chat_link', 'abandoned')),
  summary_de text check (length(summary_de) <= 1500),
  -- Jobs the caller proved to own (caller number + plate) during this call.
  verified_job_ids uuid[] not null default '{}',
  turns integer not null default 0,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (provider, provider_call_id)
);
create index phone_calls_workshop_idx on public.phone_calls (workshop_id, started_at desc);
create index phone_calls_conversation_idx on public.phone_calls (conversation_id);

alter table public.phone_calls enable row level security;
revoke all privileges on table public.phone_calls from public, anon;
grant select on table public.phone_calls to authenticated;
create policy deny_anon on public.phone_calls as restrictive for all to anon using (false) with check (false);
create policy manager_select on public.phone_calls for select to authenticated
  using (private.has_workshop_role(workshop_id, array['owner', 'meister']::public.member_role[]));

-- Outbox: SMS with a chat link in the caller's language (voice fallback,
-- docs/languages.md). Sent to the number in the payload; the caller asked
-- for it during the call.
alter table public.notifications drop constraint notifications_event_check;
alter table public.notifications add constraint notifications_event_check check (event in (
  'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
  'vehicle_received', 'ready_for_pickup', 'review_request',
  'campaign_hu', 'campaign_tyres', 'campaign_service',
  'approval_request', 'phone_chat_link'));

-- ---------------------------------------------------------------------------
-- Demo: agent settings and four calls with transcripts.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_phone_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_job_id uuid;
  v_cust_id uuid;
  v_conv uuid;
  v_call record;
  v_turn jsonb;
  v_at timestamptz;
  calls jsonb := $json$[
    {"lang": "de", "outcome": "booked", "from": "+49 151 23456781", "hours_ago": 3, "minutes": 3,
     "summary": "Kunde meldet quietschende Bremsen vorne. Bremsen-Check gebucht, SMS-Bestätigung gewünscht.",
     "turns": [
       ["assistant", "Autowerkstatt Nord, hier spricht der digitale Telefonassistent – ich bin eine KI. Wie kann ich helfen?"],
       ["user", "Hallo, meine Bremsen quietschen vorne seit ein paar Tagen."],
       ["assistant", "Das schauen wir uns gern an. Dafür gibt es unseren kostenlosen Bremsen-Check, er dauert etwa zwanzig Minuten. Der genaue Befund steht erst nach der Prüfung fest. Wann passt es Ihnen?"],
       ["user", "Am liebsten morgen Vormittag."],
       ["assistant", "Morgen um neun Uhr oder um zehn Uhr dreißig wäre frei. Was ist Ihnen lieber?"],
       ["user", "Neun Uhr. Golf, Kennzeichen BS-TB 412, Thomas Bergmann."],
       ["assistant", "Danke. Ich buche den Bremsen-Check morgen um neun Uhr für den Golf BS-TB 412 auf Thomas Bergmann. Darf ich Ihnen eine SMS-Bestätigung an diese Nummer schicken?"],
       ["user", "Ja, gerne."],
       ["assistant", "Erledigt. Sie bekommen gleich eine SMS. Auf Wiederhören!"]
     ]},
    {"lang": "tr", "outcome": "rescheduled", "from": "+49 176 44112233", "hours_ago": 26, "minutes": 2,
     "summary": "Kunde Yılmaz hat seinen Termin (BMW, WF-MY 345) telefonisch um einen Tag verschoben. Gespräch auf Türkisch.",
     "turns": [
       ["assistant", "Autowerkstatt Nord, hier spricht der digitale Telefonassistent – ich bin eine KI. Wie kann ich helfen?"],
       ["user", "Merhaba, randevumu değiştirmem lazım."],
       ["assistant", "Merhaba! Elbette. Plakanızı söyler misiniz? Bu numaradan aradığınız için randevunuzu bulabilirim."],
       ["user", "WF-MY 345."],
       ["assistant", "Randevunuzu buldum. Bir gün sonra aynı saatte veya öğleden sonra saat ikide yer var. Hangisi uygun?"],
       ["user", "Ertesi gün aynı saat olsun."],
       ["assistant", "Tamam, randevunuzu taşıdım. Kısa süre içinde SMS ile onay alacaksınız. İyi günler!"]
     ]},
    {"lang": "ru", "outcome": "message", "from": "+49 157 33221100", "hours_ago": 5, "minutes": 2,
     "summary": "Kundin fragt nach Kulanz für eine im Sommer getauschte Batterie, die schwächelt. Rückruf durch den Meister erbeten (Gewährleistungsfrage).",
     "turns": [
       ["assistant", "Autowerkstatt Nord, hier spricht der digitale Telefonassistent – ich bin eine KI. Wie kann ich helfen?"],
       ["user", "Здравствуйте, летом вы меняли мне аккумулятор, а машина снова плохо заводится."],
       ["assistant", "Здравствуйте! Мне жаль это слышать. Вопросы гарантии решает мастер. Я передам ваше сообщение, и вам перезвонят в рабочее время. Можно перезвонить на этот номер?"],
       ["user", "Да, конечно."],
       ["assistant", "Спасибо, я всё передал. До свидания!"]
     ]},
    {"lang": "ku", "outcome": "chat_link", "from": "+49 163 7788990", "hours_ago": 50, "minutes": 1,
     "summary": "Anrufer sprach Kurmandschi (Telefonstimme dafür nicht verfügbar). Deutsch/Englisch angeboten, Anrufer wollte lieber schreiben – SMS mit Chat-Link auf Kurmandschi verschickt.",
     "turns": [
       ["assistant", "Autowerkstatt Nord, hier spricht der digitale Telefonassistent – ich bin eine KI. Wie kann ich helfen?"],
       ["user", "Silav, ez dixwazim ji bo erebeya xwe randevûyekê bigirim."],
       ["assistant", "Entschuldigung, auf Kurmandschi kann ich am Telefon leider nicht gut sprechen. Möchten Sie auf Deutsch oder Englisch weitermachen? Oder ich schicke Ihnen eine SMS mit einem Link zu unserem Chat – dort kann ich auf Kurmandschi schreiben."],
       ["user", "SMS, ji kerema xwe."],
       ["assistant", "Gerne, die SMS mit dem Chat-Link ist unterwegs. Auf Wiederhören!"]
     ]}
  ]$json$::jsonb;
begin
  delete from phone_calls where workshop_id = ws;
  delete from ai_conversations where workshop_id = ws and channel = 'phone';

  update workshops set settings = settings || jsonb_build_object('phone', jsonb_build_object(
    'enabled', true, 'answerMode', 'always',
    'greetingDe', 'Autowerkstatt Nord, hier spricht der digitale Telefonassistent – ich bin eine KI. Wie kann ich helfen?',
    'greetingEn', 'Autowerkstatt Nord, this is the digital phone assistant – I am an AI. How can I help?',
    'transferNumber', '+495312345671', 'number', '+495312345679'))
  where id = ws;

  for v_call in select * from jsonb_array_elements(calls) as c(v) loop
    v_at := now() - make_interval(hours => (v_call.v ->> 'hours_ago')::int);
    v_job_id := null;
    v_cust_id := null;
    if v_call.v ->> 'outcome' in ('booked', 'rescheduled') then
      select j.id, j.customer_id into v_job_id, v_cust_id from jobs j
      where j.workshop_id = ws and j.starts_at > now() and j.status = 'angenommen'
        and j.license_plate = case when v_call.v ->> 'outcome' = 'booked' then 'BS-TB 412' else 'WF-MY 345' end
      order by j.starts_at limit 1;
      if v_job_id is null then
        select j.id, j.customer_id into v_job_id, v_cust_id from jobs j
        where j.workshop_id = ws and j.starts_at > now() and j.status = 'angenommen' and j.source = 'phone'
        order by j.starts_at limit 1;
      end if;
      if v_job_id is not null and v_call.v ->> 'outcome' = 'booked' then
        update jobs set source = 'phone', created_by_ai = true where id = v_job_id;
      end if;
    end if;

    insert into ai_conversations (workshop_id, channel, token_hash, status, language, customer_phone, customer_id,
      job_id, summary_de, handoff_reason_de, handoff_urgency, user_message_count, privacy_accepted_at,
      created_at, updated_at, last_message_at)
    values (ws, 'phone', md5(random()::text), case v_call.v ->> 'outcome' when 'booked' then 'booked' when 'message' then 'handoff' else 'closed' end,
      v_call.v ->> 'lang', v_call.v ->> 'from', v_cust_id,
      case when v_call.v ->> 'outcome' = 'booked' then v_job_id end, v_call.v ->> 'summary',
      case when v_call.v ->> 'outcome' = 'message' then 'Gewährleistungsfrage Batterie – Rückruf erbeten' end,
      case when v_call.v ->> 'outcome' = 'message' then 'normal' end,
      (select count(*) from jsonb_array_elements(v_call.v -> 'turns') t where t ->> 0 = 'user'),
      v_at, v_at, v_at, v_at + make_interval(mins => (v_call.v ->> 'minutes')::int))
    returning id into v_conv;

    for v_turn in select * from jsonb_array_elements(v_call.v -> 'turns') loop
      insert into ai_messages (conversation_id, workshop_id, role, content, display_text, created_at)
      values (v_conv, ws, v_turn ->> 0, jsonb_build_array(jsonb_build_object('type', 'text', 'text', v_turn ->> 1)),
        v_turn ->> 1, v_at);
      v_at := v_at + interval '12 seconds';
    end loop;

    insert into phone_calls (workshop_id, conversation_id, provider, provider_call_id, from_number, to_number, language,
      status, outcome, summary_de, turns, started_at, ended_at)
    values (ws, v_conv, 'mock', 'demo-' || v_conv, v_call.v ->> 'from', '+495312345679', v_call.v ->> 'lang',
      'completed', v_call.v ->> 'outcome', v_call.v ->> 'summary',
      (select count(*) from jsonb_array_elements(v_call.v -> 'turns') t where t ->> 0 = 'user'),
      now() - make_interval(hours => (v_call.v ->> 'hours_ago')::int),
      now() - make_interval(hours => (v_call.v ->> 'hours_ago')::int) + make_interval(mins => (v_call.v ->> 'minutes')::int));
  end loop;
end;
$$;
revoke all on function demo_admin.seed_phone_demo() from public, anon, authenticated;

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
  perform demo_admin.seed_inspection_demo();
  perform demo_admin.seed_estimates_demo();
  perform demo_admin.seed_phone_demo();
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;
revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
