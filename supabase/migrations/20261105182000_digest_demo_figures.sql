-- Demo digest: figures matching the seeded history.

create or replace function demo_admin.seed_digest_demo()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_week date := date_trunc('week', (now() at time zone 'Europe/Berlin')::date)::date - 7;
begin
  delete from ai_digests where workshop_id = ws;
  insert into ai_digests (workshop_id, week_start, aggregates, recommendations, status, model, created_at)
  values (ws, v_week,
    jsonb_build_object(
      'note', 'Demo-Digest (beim Reset hinterlegt)',
      'utilizationByWeekday', jsonb_build_object('Mo', 41, 'Di', 44, 'Mi', 40, 'Do', 25, 'Fr', 42),
      'noShowRatePercent', 4.6,
      'approvalRatePercent', 62,
      'sources', jsonb_build_object('Website', 29, 'KI-Chat', 18, 'Telefon', 19, 'Manuell', 34)),
    jsonb_build_array(
      jsonb_build_object('title', 'Donnerstag füllen: Klima-Aktion',
        'detail', 'Donnerstags war die Arbeitszeit der Mechaniker nur zu 25 % verplant (andere Tage 40–44 %). Eine Klimaservice-Aktion „Donnerstag 15 % günstiger“ per Kampagne an Kunden mit Werbe-Einwilligung würde die Lücke mit einer kurzen, gut planbaren Leistung füllen.',
        'metric', 'Auslastung Do 25 %'),
      jsonb_build_object('title', 'Zahnriemen-Termine mit Anzahlung absichern',
        'detail', 'Zwei der drei Nichterscheinen betrafen lange Termine über 3 Stunden. Die Anzahlung für Zahnriemen und Stoßdämpfer ist aktiv; prüfen Sie, ob sie auch für Bremsen komplett (2 Std.) sinnvoll ist.',
        'metric', 'Nichterscheinen 4,6 %'),
      jsonb_build_object('title', 'Freigaben schneller verschicken',
        'detail', 'Befunde wurden im Schnitt 70 Minuten nach dem Foto an den Kunden geschickt; Freigaben, die innerhalb von 30 Minuten rausgingen, wurden häufiger angenommen. Den Meister bei offenen Befunden in der App erinnern.',
        'metric', 'Freigabequote 62 %'),
      jsonb_build_object('title', 'KI-Chat auf der Startseite sichtbarer machen',
        'detail', 'Buchungen über den KI-Chat haben eine höhere Quote an Zusatzleistungen. Ein Hinweis „Termin per Chat – auch auf Türkisch, Russisch, Arabisch“ im Hero-Bereich könnte den Anteil erhöhen.',
        'metric', 'KI-Chat 18 % der Buchungen')),
    'done', 'seed', now() - interval '2 days');
end;
$$;
revoke all on function demo_admin.seed_digest_demo() from public, anon, authenticated;

select demo_admin.seed_digest_demo();
