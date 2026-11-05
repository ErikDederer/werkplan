-- Phase 4: digital vehicle inspection and approval of additional work.
--
-- Mechanics record findings in the mobile app (photos, urgency, typed or
-- spoken note). WerkPlan transcribes the voice note, lets Claude write a
-- customer-friendly explanation in the customer's language and proposes a
-- catalog item with its price. The Meister reviews and sends an approval
-- link (outbox event 'approval_request'); the customer approves or
-- declines each item on a public page (signed token, no login).
--
-- Media live in the private Storage bucket 'inspection-media' under
-- <workshop_id>/<job_id>/…; only the WerkPlan server writes (service role),
-- members may read their workshop's objects through RLS.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.inspection_findings (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  mechanic_id uuid references public.mechanics (id) on delete set null,
  urgency text not null check (urgency in ('red', 'yellow', 'green')),
  -- What the mechanic typed (German or whatever they speak).
  note text check (length(note) <= 2000),
  voice_path text,
  -- Speech-to-text of the voice note, unchanged.
  transcript text,
  transcript_simulated boolean not null default false,
  -- Short German label for staff (job, Kostenvoranschlag, analytics).
  title_de text check (length(title_de) <= 200),
  -- Explanation for the customer in customer_language, plus a German
  -- version the Meister can check.
  customer_text text check (length(customer_text) <= 2000),
  customer_text_de text check (length(customer_text_de) <= 2000),
  customer_language text check (customer_language is null or customer_language ~ '^[a-z]{2,3}$'),
  -- Proposed catalog item; prices are copied from the catalog and may be
  -- adjusted by the Meister before sending.
  service_id uuid references public.services (id) on delete set null,
  price_min_cents integer check (price_min_cents >= 0),
  price_max_cents integer check (price_max_cents >= 0),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 6),
  ai_status text not null default 'pending'
    check (ai_status in ('pending', 'done', 'offline', 'failed', 'skipped')),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'approved', 'declined', 'withdrawn')),
  sent_at timestamptz,
  sent_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inspection_findings_job_idx on public.inspection_findings (job_id, created_at);
create index inspection_findings_workshop_idx on public.inspection_findings (workshop_id, created_at desc);
create index inspection_findings_service_idx on public.inspection_findings (service_id);
create index inspection_findings_mechanic_idx on public.inspection_findings (mechanic_id);
create index inspection_findings_created_by_idx on public.inspection_findings (created_by);
create index inspection_findings_sent_by_idx on public.inspection_findings (sent_by);

create trigger inspection_findings_set_updated_at before update on public.inspection_findings
  for each row execute function private.set_updated_at();

-- Voice notes as ordinary job notes: audio + transcript + German summary.
create table public.job_voice_notes (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  mechanic_id uuid references public.mechanics (id) on delete set null,
  audio_path text not null,
  duration_seconds integer check (duration_seconds between 0 and 600),
  transcript text,
  transcript_simulated boolean not null default false,
  summary_de text check (length(summary_de) <= 1000),
  language text check (language is null or language ~ '^[a-z]{2,3}$'),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  created_at timestamptz not null default now()
);
create index job_voice_notes_job_idx on public.job_voice_notes (job_id, created_at);
create index job_voice_notes_workshop_idx on public.job_voice_notes (workshop_id);
create index job_voice_notes_mechanic_idx on public.job_voice_notes (mechanic_id);
create index job_voice_notes_created_by_idx on public.job_voice_notes (created_by);

-- ---------------------------------------------------------------------------
-- RLS: members read their workshop's rows; all writes go through WerkPlan.
-- ---------------------------------------------------------------------------

alter table public.inspection_findings enable row level security;
alter table public.job_voice_notes enable row level security;

revoke all privileges on table public.inspection_findings, public.job_voice_notes from public, anon;
grant select on table public.inspection_findings, public.job_voice_notes to authenticated;

create policy deny_anon on public.inspection_findings as restrictive for all to anon using (false) with check (false);
create policy deny_anon on public.job_voice_notes as restrictive for all to anon using (false) with check (false);

create policy member_select on public.inspection_findings for select to authenticated
  using (private.is_workshop_member(workshop_id));
create policy member_select on public.job_voice_notes for select to authenticated
  using (private.is_workshop_member(workshop_id));

-- ---------------------------------------------------------------------------
-- Storage: private bucket, members may read their workshop's folder.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inspection-media', 'inspection-media', false, 15728640, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic',
  'audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/webm', 'audio/wav', 'audio/x-wav'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- First path segment is the workshop id; a malformed name never matches.
create or replace function private.storage_workshop_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(p_name, '/', 1)::uuid end;
$$;
grant execute on function private.storage_workshop_id(text) to authenticated;

drop policy if exists werkplan_inspection_media_select on storage.objects;
create policy werkplan_inspection_media_select on storage.objects for select to authenticated
  using (bucket_id = 'inspection-media' and private.is_workshop_member(private.storage_workshop_id(name)));

-- ---------------------------------------------------------------------------
-- Outbox: approval links go out like every other customer message.
-- ---------------------------------------------------------------------------

alter table public.notifications drop constraint notifications_event_check;
alter table public.notifications add constraint notifications_event_check check (event in (
  'booking_confirmation', 'booking_rescheduled', 'booking_cancelled', 'reminder',
  'vehicle_received', 'ready_for_pickup', 'review_request',
  'campaign_hu', 'campaign_tyres', 'campaign_service',
  'approval_request'));

-- ---------------------------------------------------------------------------
-- Demo data: findings with placeholder photos (served from /demo-media),
-- one job waiting for review, one waiting for the customer, decided ones
-- for the conversion figures.
-- ---------------------------------------------------------------------------

create or replace function demo_admin.seed_inspection_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_tz text;
  v_today date;
  -- Customer texts per finding kind and language (others fall back to en).
  texts jsonb := $json${
    "brake": {
      "title": "Bremsbeläge vorne verschlissen (2 mm)",
      "de": "Die vorderen Bremsbeläge sind fast vollständig abgenutzt (noch 2 mm, neu sind es 12 mm). Dadurch verlängert sich der Bremsweg, und die Bremsscheiben können beschädigt werden. Wir empfehlen, die Beläge jetzt zu erneuern.",
      "en": "The front brake pads are almost completely worn (2 mm left, new pads have 12 mm). This lengthens the braking distance and can damage the brake discs. We recommend replacing the pads now.",
      "tr": "Ön fren balataları neredeyse tamamen aşınmış (2 mm kalmış, yeni balata 12 mm). Bu, fren mesafesini uzatır ve fren disklerine zarar verebilir. Balataların şimdi değiştirilmesini öneriyoruz.",
      "ru": "Передние тормозные колодки почти полностью изношены (осталось 2 мм, у новых — 12 мм). Из-за этого увеличивается тормозной путь, и могут пострадать тормозные диски. Рекомендуем заменить колодки сейчас.",
      "uk": "Передні гальмівні колодки майже повністю зношені (залишилося 2 мм, у нових — 12 мм). Через це збільшується гальмівний шлях, а гальмівні диски можуть пошкодитися. Радимо замінити колодки зараз.",
      "pl": "Przednie klocki hamulcowe są prawie całkowicie zużyte (zostały 2 mm, nowe mają 12 mm). Wydłuża to drogę hamowania i może uszkodzić tarcze hamulcowe. Zalecamy wymianę klocków teraz.",
      "ar": "تآكلت وسادات الفرامل الأمامية بالكامل تقريبًا (تبقى 2 مم، والجديدة 12 مم). هذا يطيل مسافة الكبح وقد يتلف أقراص الفرامل. ننصح باستبدال الوسادات الآن."
    },
    "battery": {
      "title": "Batterie schwach (Starttest 61 %)",
      "de": "Ihre Batterie hat im Test nur noch 61 % ihrer Startleistung. Bei Frost kann das Auto dann morgens nicht mehr anspringen. Ein Austausch ist nicht sofort nötig, vor dem Winter aber sinnvoll.",
      "en": "Your battery only delivered 61 % of its starting power in our test. In frosty weather the car may not start in the morning. Replacing it is not urgent, but sensible before winter.",
      "tr": "Aküünüz testte marş gücünün yalnızca %61'ini verdi. Soğuk havalarda araç sabah çalışmayabilir. Değişim acil değil, ancak kıştan önce mantıklı olur.",
      "ru": "Аккумулятор при проверке показал только 61 % пусковой мощности. В мороз машина может утром не завестись. Замена не срочная, но перед зимой разумна.",
      "uk": "Акумулятор під час перевірки показав лише 61 % пускової потужності. У мороз авто може зранку не завестися. Заміна не термінова, але перед зимою доречна.",
      "pl": "Akumulator w teście osiągnął tylko 61 % mocy rozruchowej. Przy mrozie samochód może rano nie odpalić. Wymiana nie jest pilna, ale przed zimą rozsądna.",
      "ar": "أعطت البطارية في الاختبار 61٪ فقط من قدرة التشغيل. في الصقيع قد لا تعمل السيارة صباحًا. الاستبدال ليس عاجلاً، لكنه مستحسن قبل الشتاء."
    },
    "tyres": {
      "title": "Reifenprofil vorne 4 mm",
      "de": "Die Vorderreifen haben noch 4 mm Profil. Das ist in Ordnung; für den nächsten Winter empfehlen wir neue Reifen. Heute ist nichts zu tun.",
      "en": "The front tyres still have 4 mm of tread. That is fine for now; we recommend new tyres for next winter. Nothing needs to be done today.",
      "tr": "Ön lastiklerde hâlâ 4 mm diş derinliği var. Şimdilik sorun yok; gelecek kış için yeni lastik öneriyoruz. Bugün bir şey yapmaya gerek yok.",
      "ru": "У передних шин ещё 4 мм протектора. Пока это нормально; к следующей зиме рекомендуем новые шины. Сегодня ничего делать не нужно.",
      "uk": "Передні шини мають ще 4 мм протектора. Поки що це нормально; на наступну зиму радимо нові шини. Сьогодні нічого робити не потрібно.",
      "pl": "Przednie opony mają jeszcze 4 mm bieżnika. Na razie to wystarczy; na następną zimę zalecamy nowe opony. Dziś nic nie trzeba robić.",
      "ar": "لا يزال عمق نقشة الإطارات الأمامية 4 مم. هذا مقبول حاليًا؛ ننصح بإطارات جديدة للشتاء القادم. لا حاجة لأي إجراء اليوم."
    },
    "shocks": {
      "title": "Stoßdämpfer hinten links undicht",
      "de": "Am hinteren linken Stoßdämpfer tritt Öl aus. Das Auto federt dadurch stärker nach und liegt in Kurven unruhiger. Wir empfehlen, beide hinteren Stoßdämpfer zu erneuern.",
      "en": "The rear left shock absorber is leaking oil. The car bounces more and feels less stable in corners. We recommend replacing both rear shock absorbers.",
      "tr": "Sol arka amortisörden yağ sızıyor. Araç daha fazla yaylanıyor ve virajlarda daha az dengeli. Her iki arka amortisörün değiştirilmesini öneriyoruz.",
      "ru": "Из заднего левого амортизатора вытекает масло. Машина сильнее раскачивается и менее устойчива в поворотах. Рекомендуем заменить оба задних амортизатора.",
      "uk": "Із заднього лівого амортизатора витікає олива. Авто сильніше розгойдується і менш стійке в поворотах. Радимо замінити обидва задні амортизатори.",
      "pl": "Z lewego tylnego amortyzatora wycieka olej. Samochód mocniej się buja i jest mniej stabilny w zakrętach. Zalecamy wymianę obu tylnych amortyzatorów.",
      "ar": "يتسرب الزيت من ممتص الصدمات الخلفي الأيسر. تهتز السيارة أكثر وتكون أقل ثباتًا في المنعطفات. ننصح باستبدال ممتصي الصدمات الخلفيين."
    }
  }$json$::jsonb;
  kinds text[] := array['brake', 'battery', 'tyres', 'shocks'];
  urgencies text[] := array['red', 'yellow', 'green', 'red'];
  slugs text[] := array['bremsbelaege-vorne', 'batterie', null, 'stossdaempfer'];
  photos text[] := array['demo/inspection/bremsbelaege.svg', 'demo/inspection/batterie.svg',
                         'demo/inspection/reifenprofil.svg', 'demo/inspection/stossdaempfer.svg'];
  notes text[] := array[
    'Beläge vorne 2 mm, Scheiben noch ok aber leicht riefig',
    'Batterie Starttest 61 Prozent, Baujahr 2019',
    'Profil vorne 4 mm, hinten 6 mm',
    'Dämpfer hinten links ölfeucht, Federweg auffällig'];
  v_job record;
  v_lang text;
  v_k int;
  v_n int := 0;
  v_service record;
  v_state text;
begin
  select timezone into v_tz from workshops where id = ws;
  v_today := (now() at time zone v_tz)::date;
  delete from inspection_findings where workshop_id = ws;
  delete from job_voice_notes where workshop_id = ws;

  -- Today: jobs in the workshop get findings in three review states.
  for v_job in
    select j.id, j.mechanic_id, c.preferred_language as lang, j.status
    from jobs j join customers c on c.id = j.customer_id
    where j.workshop_id = ws and j.date = v_today and j.status in ('in_arbeit', 'fertig', 'angenommen')
    order by (c.preferred_language in ('tr', 'ru', 'uk', 'pl', 'ar')) desc, j.starts_at
    limit 3
  loop
    v_n := v_n + 1;
    v_lang := case when v_job.lang in ('de', 'en', 'tr', 'ru', 'uk', 'pl', 'ar') then v_job.lang else 'en' end;
    -- 1st: draft, ready for the Meister · 2nd: sent, waiting for the customer · 3rd: decided
    v_state := (array['draft', 'sent', 'decided'])[v_n];
    if v_job.status = 'angenommen' then
      update jobs set checked_in_at = coalesce(checked_in_at, now() - interval '2 hours') where id = v_job.id;
    end if;
    foreach v_k in array (case v_n when 1 then array[1, 3] when 2 then array[4, 2] else array[1, 2] end) loop
      select id, price_min_cents, price_max_cents into v_service from services
      where workshop_id = ws and slug = slugs[v_k];
      insert into inspection_findings (
        workshop_id, job_id, mechanic_id, urgency, note, title_de, customer_text, customer_text_de,
        customer_language, service_id, price_min_cents, price_max_cents, photo_paths, ai_status,
        status, sent_at, decided_at, created_at)
      values (
        ws, v_job.id, v_job.mechanic_id, urgencies[v_k], notes[v_k], texts -> kinds[v_k] ->> 'title',
        texts -> kinds[v_k] ->> v_lang, texts -> kinds[v_k] ->> 'de', v_lang,
        v_service.id, v_service.price_min_cents, v_service.price_max_cents, array[photos[v_k]], 'done',
        case v_state when 'draft' then 'draft' when 'sent' then 'sent'
          else (case when v_k = 1 then 'approved' else 'declined' end) end,
        case when v_state <> 'draft' then now() - interval '90 minutes' end,
        case when v_state = 'decided' then now() - interval '40 minutes' end,
        now() - interval '2 hours');
    end loop;
  end loop;

  -- Past two weeks: decided findings on finished jobs (approval conversion).
  for v_job in
    select j.id, j.mechanic_id, c.preferred_language as lang, j.starts_at
    from jobs j join customers c on c.id = j.customer_id
    where j.workshop_id = ws and j.date between v_today - 14 and v_today - 1
      and j.status in ('fertig', 'abgeholt') and random() < 0.35
  loop
    v_k := 1 + floor(random() * 4)::int;
    v_lang := case when v_job.lang in ('de', 'en', 'tr', 'ru', 'uk', 'pl', 'ar') then v_job.lang else 'en' end;
    select id, price_min_cents, price_max_cents into v_service from services
    where workshop_id = ws and slug = slugs[v_k];
    insert into inspection_findings (
      workshop_id, job_id, mechanic_id, urgency, note, title_de, customer_text, customer_text_de,
      customer_language, service_id, price_min_cents, price_max_cents, photo_paths, ai_status,
      status, sent_at, decided_at, created_at)
    values (
      ws, v_job.id, v_job.mechanic_id, urgencies[v_k], notes[v_k], texts -> kinds[v_k] ->> 'title',
      texts -> kinds[v_k] ->> v_lang, texts -> kinds[v_k] ->> 'de', v_lang,
      v_service.id, v_service.price_min_cents, v_service.price_max_cents, array[photos[v_k]], 'done',
      case when urgencies[v_k] = 'green' then 'sent'
           when random() < (case urgencies[v_k] when 'red' then 0.8 else 0.45 end) then 'approved'
           else 'declined' end,
      v_job.starts_at + interval '1 hour',
      case when urgencies[v_k] <> 'green' then v_job.starts_at + interval '2 hours' end,
      v_job.starts_at + interval '40 minutes');
  end loop;

  -- A spoken note on the first job with findings (audio is a demo file).
  insert into job_voice_notes (workshop_id, job_id, mechanic_id, audio_path, duration_seconds, transcript,
                               transcript_simulated, summary_de, language, status, created_at)
  select ws, f.job_id, f.mechanic_id, 'demo/voice/sprachnotiz.m4a', 14,
    'Bremsbeläge vorne sind fast runter, zwei Millimeter. Scheiben gehen noch. Reifen vorne vier Millimeter, Kunde sollte im Frühjahr neue nehmen.',
    false, 'Bremsbeläge vorne 2 mm (erneuern), Scheiben in Ordnung. Vorderreifen 4 mm – neue Reifen zum Frühjahr empfehlen.',
    'de', 'done', now() - interval '110 minutes'
  from inspection_findings f
  where f.workshop_id = ws and f.status = 'draft'
  limit 1;
end;
$$;

revoke all on function demo_admin.seed_inspection_demo() from public, anon, authenticated;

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
  perform set_config('werkplan.suppress_notifications', 'off', true);
end;
$$;

revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

select * from demo_admin.reset_werkplan_demo();
