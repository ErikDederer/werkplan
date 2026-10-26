-- Demo data for the public demo workshop "Autowerkstatt Nord" (Braunschweig).
--
-- demo_admin.reset_werkplan_demo() is the single seed: `npm run db:seed`
-- calls it, and pg_cron runs it nightly so visitor-entered data never
-- lingers for more than a day. Replaces sql/demo_reset.sql.
--
-- Deterministic (setseed) so every reset produces the same demo story
-- relative to "today". Jobs are placed through the same constraints the
-- slot engine enforces: within opening hours and the mechanic's shift,
-- mechanic qualified and not absent, a bay of the required type free —
-- the exclusion constraints on jobs reject anything that overlaps.

create schema if not exists demo_admin;
revoke all on schema demo_admin from public, anon, authenticated;

create or replace function demo_admin.random_vin(wmi text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  chars constant text := 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
  result text := wmi || 'ZZZ';
begin
  for i in 1..(17 - length(result)) loop
    result := result || substr(chars, 1 + floor(random() * length(chars))::int, 1);
  end loop;
  return result;
end;
$$;

create or replace function demo_admin.reset_werkplan_demo()
returns table (job_count int, customer_count int, request_count int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws constant uuid := '11111111-1111-4111-8111-111111111111';
  v_tz text;
  v_today date;
  v_now_local timestamp;

  -- Mechanics keep fixed ids so workshop_members.mechanic_id (logins for
  -- the mobile app) survive resets.
  m_ids uuid[] := array[
    'aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002',
    'aaaaaaaa-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000004',
    'aaaaaaaa-0000-4000-8000-000000000005']::uuid[];

  -- Customers (index-aligned arrays)
  c_names text[] := array[
    'Thomas Bergmann', 'Petra Schmidt', 'Mehmet Yılmaz', 'Olga Petrova', 'Piotr Nowak',
    'Anna Hoffmann', 'Oksana Kovalenko', 'Ahmad Al-Hassan', 'Stefan Klein', 'Julia Neumann',
    'Ioana Popescu', 'Markus Becker', 'Sandra Vogel', 'Emre Demir', 'Kowalski Spedition GmbH',
    'Nicole Sander', 'Giorgos Papadopoulos', 'Katrin Weiß', 'Sergej Wagner', 'Lea Hartmann',
    'Dragan Petrović', 'Fatemeh Rahimi', 'Jürgen Albrecht', 'James Miller'];
  c_phones text[] := array[
    '+49 151 23456781', '+49 160 9988771', '+49 176 44112233', '+49 157 33221100', '+49 152 77665544',
    '+49 171 2233445', '+49 159 0011223', '+49 178 5566778', '+49 162 3344556', '+49 170 1122334',
    '+49 155 6677889', '+49 173 9988776', '+49 151 4455667', '+49 176 2211009', '+49 531 2847710',
    '+49 160 5544332', '+49 157 8899001', '+49 152 6655443', '+49 175 3322110', '+49 179 1100998',
    '+49 163 7788990', '+49 174 2299887', '+49 531 336699', '+49 156 4433221'];
  c_emails text[] := array[
    't.bergmann@example.de', 'petra.schmidt@example.de', 'm.yilmaz@example.de', 'olga.petrova@example.de', 'p.nowak@example.de',
    null, 'o.kovalenko@example.de', 'ahmad.alhassan@example.de', 'stefan.klein@example.de', 'j.neumann@example.de',
    'ioana.popescu@example.de', 'markus.becker@example.de', 'sandra.vogel@example.de', 'emre.demir@example.de', 'fuhrpark@kowalski-spedition.example',
    'nicole.sander@example.de', 'g.papadopoulos@example.de', null, 'sergej.wagner@example.de', 'lea.hartmann@example.de',
    'd.petrovic@example.de', 'f.rahimi@example.de', null, 'james.miller@example.com'];
  c_langs text[] := array[
    'de', 'de', 'tr', 'ru', 'pl', 'de', 'uk', 'ar', 'de', 'de',
    'ro', 'de', 'de', 'tr', 'de', 'de', 'el', 'de', 'ru', 'de',
    'hr', 'fa', 'de', 'en'];

  -- Vehicles (index-aligned arrays; v_cust points into the customer arrays)
  v_cust int[] := array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 1, 9, 12, 4];
  v_makes text[] := array[
    'Volkswagen', 'Opel', 'BMW', 'Škoda', 'Ford', 'Renault', 'Volkswagen', 'Mercedes-Benz', 'Audi', 'BMW',
    'Dacia', 'Volkswagen', 'Toyota', 'Mercedes-Benz', 'Mercedes-Benz', 'Mercedes-Benz', 'Volkswagen', 'Seat', 'Hyundai', 'Opel',
    'Volkswagen', 'Fiat', 'Škoda', 'Kia', 'Mercedes-Benz', 'Ford', 'Smart', 'Volkswagen', 'BMW', 'Renault'];
  v_models text[] := array[
    'Golf VII', 'Astra K', '3er (F30)', 'Octavia (5E)', 'Focus (Mk4)', 'Clio V', 'Passat B8', 'C-Klasse (W205)', 'A4 (B9)', '1er (F20)',
    'Duster', 'Tiguan', 'Yaris', 'A-Klasse (W177)', 'Sprinter', 'Sprinter', 'Crafter', 'Leon', 'i30', 'Corsa',
    'Golf VII', '500', 'Superb', 'Ceed', 'E-Klasse (W212)', 'Kuga', 'fortwo', 'up!', 'X3 (G01)', 'Kangoo'];
  v_years int[] := array[
    2017, 2019, 2016, 2018, 2020, 2021, 2015, 2017, 2019, 2018,
    2020, 2021, 2019, 2019, 2020, 2021, 2019, 2018, 2017, 2016,
    2014, 2020, 2019, 2021, 2012, 2020, 2015, 2016, 2018, 2014];
  -- Only entries from the HSN/TSN demo table (lib/domain/vehicle-lookup.ts).
  v_hsns text[] := array[
    '0603', '0035', '0005', '7107', '8566', '1004', '0603', '1313', '0588', '0005',
    null, null, null, '1313', null, null, null, null, null, null,
    '0603', null, null, null, null, null, null, null, null, null];
  v_tsns text[] := array[
    'AGV', 'AVZ', 'ASN', 'ABD', 'ABC', 'ABE', 'ACJ', 'AWB', 'ABA', 'APT',
    null, null, null, 'AJL', null, null, null, null, null, null,
    'AGV', null, null, null, null, null, null, null, null, null];
  v_plates text[] := array[
    'BS-TB 412', 'BS-PS 77', 'WF-MY 345', 'BS-OP 908', 'SZ-PN 220', 'BS-AH 1503', 'BS-OK 66', 'GF-AA 777', 'BS-SK 230', 'BS-JN 19',
    'BS-IP 314', 'BS-MB 880', 'BS-SV 45', 'WF-ED 60', 'BS-KS 101', 'BS-KS 102', 'BS-KS 103', 'BS-NS 512', 'BS-GP 71', 'PE-KW 88',
    'BS-SW 1990', 'BS-LH 5', 'BS-DP 404', 'BS-FR 211', 'BS-JA 1960', 'WF-JM 321', 'BS-TB 413', 'BS-SK 231', 'BS-MB 881', 'BS-OP 909'];
  v_kms int[] := array[
    98400, 61200, 142300, 118700, 54300, 28900, 187400, 132000, 89100, 72400,
    66000, 41200, 38700, 57800, 214000, 176500, 248900, 93400, 121000, 109800,
    201300, 27100, 156700, 33900, 268400, 47800, 64200, 51800, 99000, 172000];
  v_wmis text[] := array[
    'WVW', 'W0L', 'WBA', 'TMB', 'WF0', 'VF1', 'WVW', 'WDD', 'WAU', 'WBA',
    'UU1', 'WVG', 'VNK', 'WDD', 'WDB', 'WDB', 'WV1', 'VSS', 'TMA', 'W0L',
    'WVW', 'ZFA', 'TMB', 'U5Y', 'WDD', 'WF0', 'WME', 'WVW', 'WBA', 'VF1'];
  -- Next HU relative to today: several due within weeks (HU campaign demo),
  -- one overdue.
  v_hu_offsets int[] := array[
    40, 210, 18, 95, 300, 480, -12, 55, 150, 25,
    260, 390, 120, 33, 70, 160, 12, 200, 44, 330,
    8, 540, 85, 410, 140, 235, 300, 60, 20, 5];

  -- Weighted service pick (late October: tyre season)
  pick_slugs text[] := array[
    'oelwechsel', 'oelwechsel', 'oelwechsel', 'inspektion', 'inspektion', 'inspektion',
    'reifenwechsel', 'reifenwechsel', 'reifenwechsel', 'reifenwechsel', 'reifenwechsel',
    'reifenmontage', 'reifenmontage', 'bremsen-check', 'bremsbelaege-vorne', 'bremsbelaege-vorne',
    'bremsen-komplett', 'hu-au-vorbereitung', 'hu-au', 'hu-au', 'klimaservice',
    'fehlerdiagnose', 'fehlerdiagnose', 'batterie', 'achsvermessung', 'stossdaempfer',
    'zahnriemen', 'auspuff', 'steinschlag', 'wintercheck', 'wintercheck'];
  start_slots text[] := array[
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
    '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30'];
  parts_by_category jsonb := '{
    "wartung":  ["Ölfilter", "Motoröl 5W-30 (5 l)", "Luftfilter", "Innenraumfilter", "Zündkerzen (Satz)"],
    "reifen":   ["Ventile (4 Stk.)", "Reifen 205/55 R16 Winter", "Reifen 225/45 R17 Winter", "Auswuchtgewichte"],
    "bremsen":  ["Bremsbeläge vorne", "Bremsscheiben vorne (Paar)", "Bremsflüssigkeit DOT 4", "Bremsbeläge hinten"],
    "pruefung": ["Glühlampe H7", "Scheibenwischer (Satz)", "Kennzeichenleuchte"],
    "klima":    ["Kältemittel R1234yf", "Innenraumfilter Aktivkohle"],
    "diagnose": ["Lambdasonde", "Zündspule", "Luftmassenmesser"],
    "motor":    ["Zahnriemensatz inkl. Wasserpumpe", "Mittelschalldämpfer", "Keilrippenriemen", "Auspuffschelle"],
    "fahrwerk": ["Stoßdämpfer vorne (Paar)", "Domlager", "Spurstangenkopf"],
    "elektrik": ["Starterbatterie 70 Ah AGM", "Batteriepolfett"],
    "karosserie": ["Harz-Reparaturset Steinschlag"]
  }';
  job_notes text[] := array[
    'Kunde wünscht Rückruf vor Abholung.',
    'Ersatzwagen gewünscht.',
    'Vorschäden an der Stoßstange hinten dokumentiert.',
    'Kundin bringt Winterreifen selbst mit, eingelagert bei uns ab Frühjahr.',
    'Quietschgeräusch beim Bremsen laut Kunde.',
    'Motorkontrollleuchte leuchtet seit letzter Woche.',
    'Fahrzeug wird vom Fuhrparkleiter gebracht, Schlüssel am Empfang.'];

  v_cust_ids uuid[] := array[]::uuid[];
  v_vehicle_ids uuid[] := array[]::uuid[];
  v_id uuid;
  v_day date;
  v_offset int;
  v_attempts int;
  v_attempt int;
  v_service record;
  v_start_local timestamp;
  v_starts timestamptz;
  v_mech record;
  v_bay record;
  v_vi int;
  v_ci int;
  v_status job_status;
  v_source text;
  v_job_id uuid;
  v_placed boolean;
  v_unassigned_left int := 3;
  v_jobs int := 0;
  v_requests int := 0;
  v_parts jsonb;
  v_job record;
begin
  perform setseed(0.4242);

  select w.timezone into v_tz from workshops w where w.id = ws;
  if v_tz is null then
    raise exception 'Demo-Werkstatt % fehlt (Migration 20261026115000 nicht angewendet?)', ws;
  end if;
  v_today := (now() at time zone v_tz)::date;
  v_now_local := now() at time zone v_tz;

  -- Wipe everything workshop-scoped except the workshop row, memberships
  -- and mechanics (upserted below).
  delete from booking_requests where workshop_id = ws;
  delete from jobs where workshop_id = ws; -- cascades job_parts, job_services
  delete from communication_consents where workshop_id = ws;
  delete from vehicles where workshop_id = ws;
  delete from customers where workshop_id = ws;
  delete from ai_audit_log where workshop_id = ws;
  delete from mechanic_absences where workshop_id = ws;
  delete from mechanic_shifts where workshop_id = ws;
  delete from workshop_hours where workshop_id = ws;
  delete from workshop_closures where workshop_id = ws;
  delete from workshop_features where workshop_id = ws;
  delete from bays where workshop_id = ws;
  delete from services where workshop_id = ws;

  -- -------------------------------------------------------------------------
  -- Workshop settings, hours, closures
  -- -------------------------------------------------------------------------
  update workshops set
    name = 'Autowerkstatt Nord',
    legal_name = 'Autowerkstatt Nord GmbH',
    phone = '+495312345670',
    email = 'info@autowerkstatt-nord-bs.de',
    street = 'Broitzemer Straße 200',
    postal_code = '38102',
    city = 'Braunschweig',
    website_url = 'https://autowerkstatt-online-buchung.vercel.app',
    plan = 'ai',
    booking_mode = 'instant',
    slot_step_minutes = 30,
    min_lead_minutes = 120,
    booking_horizon_days = 28,
    settings = jsonb_build_object(
      'googleReviewUrl', 'https://g.page/r/autowerkstatt-nord-demo/review',
      'cancellationPolicy', jsonb_build_object(
        'freeCancellationHours', 24,
        'textDe', 'Termine können bis 24 Stunden vorher kostenfrei abgesagt oder verschoben werden.',
        'textEn', 'Appointments can be cancelled or rescheduled free of charge up to 24 hours in advance.'),
      'faq', jsonb_build_array(
        jsonb_build_object('topic', 'hu',
          'questionDe', 'Bieten Sie HU/AU an?',
          'answerDe', 'Ja. Dienstags und donnerstags ist ein Prüfingenieur bei uns im Haus. Die HU/AU kostet 139–159 €, die Vorbereitung buchen Sie bei Bedarf dazu.',
          'questionEn', 'Do you offer the MOT (HU/AU)?',
          'answerEn', 'Yes. An inspector is on site on Tuesdays and Thursdays. The HU/AU costs €139–159; preparation can be booked in addition.'),
        jsonb_build_object('topic', 'reifen',
          'questionDe', 'Lagern Sie Reifen ein?',
          'answerDe', 'Ja, die Reifeneinlagerung kostet 49 € pro Saison inklusive Wäsche und Profilprüfung.',
          'questionEn', 'Do you store tyres?',
          'answerEn', 'Yes, tyre storage is €49 per season including washing and tread check.'),
        jsonb_build_object('topic', 'ersatzwagen',
          'questionDe', 'Gibt es einen Ersatzwagen?',
          'answerDe', 'Wir haben zwei Ersatzwagen (19 € pro Tag). Bitte bei der Buchung angeben.',
          'questionEn', 'Is a courtesy car available?',
          'answerEn', 'We have two courtesy cars (€19 per day). Please mention it when booking.'),
        jsonb_build_object('topic', 'zahlung',
          'questionDe', 'Wie kann ich bezahlen?',
          'answerDe', 'Bar, mit EC-Karte, Kreditkarte oder auf Rechnung für Firmenkunden.',
          'questionEn', 'How can I pay?',
          'answerEn', 'Cash, debit card, credit card, or invoice for business customers.'),
        jsonb_build_object('topic', 'anfahrt',
          'questionDe', 'Wo kann ich parken?',
          'answerDe', 'Kundenparkplätze befinden sich direkt vor der Werkstatt. Die Bushaltestelle „Broitzemer Straße“ (Linie 416) ist 2 Minuten entfernt.',
          'questionEn', 'Where can I park?',
          'answerEn', 'Customer parking is right in front of the workshop. The bus stop "Broitzemer Straße" (line 416) is a 2-minute walk.')
      )
    )
  where id = ws;

  insert into workshop_hours (workshop_id, weekday, open_time, close_time)
  select ws, d, t.open_time, t.close_time
  from generate_series(1, 5) d
  cross join (values ('08:00'::time, '12:00'::time), ('13:00'::time, '17:00'::time)) t(open_time, close_time);

  insert into workshop_closures (workshop_id, starts_on, ends_on, reason) values
    (ws, '2026-12-24', '2026-12-31', 'Betriebsferien zwischen den Jahren'),
    (ws, '2027-01-01', '2027-01-01', 'Neujahr'),
    (ws, '2027-03-26', '2027-03-26', 'Karfreitag'),
    (ws, '2027-03-29', '2027-03-29', 'Ostermontag'),
    (ws, '2027-05-01', '2027-05-01', 'Tag der Arbeit'),
    (ws, '2027-05-06', '2027-05-06', 'Christi Himmelfahrt'),
    (ws, '2027-05-17', '2027-05-17', 'Pfingstmontag'),
    (ws, '2027-10-03', '2027-10-03', 'Tag der Deutschen Einheit'),
    (ws, '2027-10-31', '2027-10-31', 'Reformationstag');

  -- -------------------------------------------------------------------------
  -- Resources
  -- -------------------------------------------------------------------------
  insert into mechanics (id, workshop_id, name, initials, color_hex, skills, daily_capacity_hours, active) values
    (m_ids[1], ws, 'Markus Fischer', 'MF', '#2563eb', array['Motor', 'Elektrik', 'HU/AU'], 8, true),
    (m_ids[2], ws, 'Sabine Krüger', 'SK', '#16a34a', array['Reifen', 'Bremsen', 'Fahrwerk'], 8, true),
    (m_ids[3], ws, 'Jonas Wittmann', 'JW', '#c026d3', array['Elektrik', 'Klimaservice', 'Motor'], 8, true),
    (m_ids[4], ws, 'Deniz Aydın', 'DA', '#ea580c', array['Motor', 'Reifen', 'HU/AU', 'Bremsen'], 7, true),
    (m_ids[5], ws, 'Tim Brandes', 'TB', '#0d9488', array['Reifen', 'Bremsen'], 8, true)
  on conflict (id) do update set
    workshop_id = excluded.workshop_id, name = excluded.name, initials = excluded.initials,
    color_hex = excluded.color_hex, skills = excluded.skills,
    daily_capacity_hours = excluded.daily_capacity_hours, active = excluded.active;
  delete from mechanics where workshop_id = ws and id <> all (m_ids);

  -- Mon–Fri with lunch break; Deniz works Mon–Thu until 16:00.
  insert into mechanic_shifts (workshop_id, mechanic_id, weekday, start_time, end_time)
  select ws, m, d, t.s, t.e
  from unnest(m_ids[1:3] || m_ids[5:5]) m
  cross join generate_series(1, 5) d
  cross join (values ('08:00'::time, '12:00'::time), ('13:00'::time, '17:00'::time)) t(s, e);
  insert into mechanic_shifts (workshop_id, mechanic_id, weekday, start_time, end_time)
  select ws, m_ids[4], d, t.s, t.e
  from generate_series(1, 4) d
  cross join (values ('08:00'::time, '12:00'::time), ('13:00'::time, '16:00'::time)) t(s, e);

  -- Jonas on holiday later this week (shows the slot engine routing around
  -- an absence), Sabine at a training day next week.
  insert into mechanic_absences (workshop_id, mechanic_id, starts_on, ends_on, reason, note) values
    (ws, m_ids[3], v_today + 3, v_today + 7, 'urlaub', 'Herbsturlaub'),
    (ws, m_ids[2], v_today + 9, v_today + 9, 'schulung', 'Hochvolt-Schulung (HV2)');

  insert into bays (workshop_id, name, bay_type, sort_order) values
    (ws, 'Hebebühne 1', 'hebebuehne', 1),
    (ws, 'Hebebühne 2', 'hebebuehne', 2),
    (ws, 'Hebebühne 3', 'hebebuehne', 3),
    (ws, 'Reifenmontageplatz', 'reifenmontage', 4),
    (ws, 'Achsmessstand', 'achsvermessung', 5),
    (ws, 'Arbeitsplatz Diagnose & Klima', 'arbeitsplatz', 6);

  -- -------------------------------------------------------------------------
  -- Service catalog (legacy slugs kept for the booking-site contract)
  -- -------------------------------------------------------------------------
  insert into services (workshop_id, slug, name_de, name_en, description_de, description_en, category,
                        duration_minutes, buffer_minutes, price_min_cents, price_max_cents,
                        required_bay_type, required_skill, online_bookable, sort_order) values
    (ws, 'oelwechsel', 'Ölwechsel inkl. Filter', 'Oil change incl. filter',
      'Motoröl nach Herstellerfreigabe, neuer Ölfilter, Füllstände geprüft.', 'Manufacturer-approved engine oil, new oil filter, fluid levels checked.',
      'wartung', 45, 10, 8900, 13900, 'hebebuehne', 'Motor', true, 10),
    (ws, 'inspektion', 'Inspektion nach Herstellervorgabe', 'Inspection to manufacturer spec',
      'Wartung laut Serviceheft, Stempel im Scheckheft, Herstellergarantie bleibt erhalten.', 'Service per the maintenance schedule, stamped service book, manufacturer warranty preserved.',
      'wartung', 120, 15, 14900, 32900, 'hebebuehne', null, true, 20),
    (ws, 'wintercheck', 'Winter-Check', 'Winter check',
      'Batterie, Frostschutz, Licht, Wischer und Reifenprofil in 20 Punkten.', 'Battery, antifreeze, lights, wipers and tread depth in 20 checkpoints.',
      'wartung', 30, 5, 2900, 2900, 'arbeitsplatz', null, true, 30),
    (ws, 'reifenwechsel', 'Räderwechsel (Sommer/Winter)', 'Seasonal wheel change',
      'Kompletträder umstecken, Luftdruck einstellen, Sichtprüfung.', 'Swap complete wheels, set tyre pressure, visual inspection.',
      'reifen', 30, 5, 3900, 5900, 'reifenmontage', 'Reifen', true, 40),
    (ws, 'reifenmontage', 'Reifenmontage inkl. Wuchten (4 Reifen)', 'Tyre fitting incl. balancing (4 tyres)',
      'Reifen auf Felge montieren, neue Ventile, Auswuchten.', 'Mount tyres on rims, new valves, balancing.',
      'reifen', 60, 10, 6900, 9900, 'reifenmontage', 'Reifen', true, 50),
    (ws, 'bremsen-check', 'Bremsen-Check', 'Brake check',
      'Beläge, Scheiben und Bremsflüssigkeit prüfen – kostenlos.', 'Pads, discs and brake fluid checked – free of charge.',
      'bremsen', 20, 5, 0, 0, 'hebebuehne', 'Bremsen', true, 60),
    (ws, 'bremsbelaege-vorne', 'Bremsbeläge vorne erneuern', 'Replace front brake pads',
      'Neue Markenbeläge, Bremssättel gereinigt, Probefahrt.', 'New brand-name pads, callipers cleaned, test drive.',
      'bremsen', 75, 10, 12900, 21900, 'hebebuehne', 'Bremsen', true, 70),
    (ws, 'bremsen-komplett', 'Bremsscheiben und -beläge (pro Achse)', 'Brake discs and pads (per axle)',
      'Scheiben und Beläge einer Achse inklusive Material.', 'Discs and pads for one axle including parts.',
      'bremsen', 120, 15, 24900, 44900, 'hebebuehne', 'Bremsen', true, 80),
    (ws, 'hu-au-vorbereitung', 'HU/AU-Vorbereitung', 'MOT preparation',
      'Vorabprüfung aller HU-relevanten Punkte, kleine Mängel direkt behoben.', 'Pre-check of all MOT-relevant items, minor defects fixed right away.',
      'pruefung', 60, 10, 4900, 7900, 'hebebuehne', 'HU/AU', true, 90),
    (ws, 'hu-au', 'HU/AU mit Prüfingenieur vor Ort', 'MOT with on-site inspector',
      'Hauptuntersuchung und Abgasuntersuchung, Prüfgebühr inklusive.', 'Main and emissions inspection, inspection fee included.',
      'pruefung', 45, 15, 13900, 15900, 'hebebuehne', 'HU/AU', true, 100),
    (ws, 'klimaservice', 'Klimaservice', 'A/C service',
      'Kältemittel absaugen und neu befüllen, Dichtheitsprüfung, Desinfektion.', 'Recover and refill refrigerant, leak test, disinfection.',
      'klima', 60, 10, 6900, 12900, 'arbeitsplatz', 'Klimaservice', true, 110),
    (ws, 'fehlerdiagnose', 'Fehlerdiagnose (Motorkontrollleuchte)', 'Fault diagnosis (engine warning light)',
      'Fehlerspeicher auslesen und gezielte Fehlersuche. Reparatur nach Absprache.', 'Read fault memory and targeted troubleshooting. Repair after consultation.',
      'diagnose', 45, 5, 4900, 8900, 'arbeitsplatz', 'Elektrik', true, 120),
    (ws, 'batterie', 'Batterie prüfen und tauschen', 'Battery test and replacement',
      'Batterietest, bei Bedarf neue Markenbatterie inkl. Einbau und Codierung.', 'Battery test, new brand-name battery incl. fitting and coding if needed.',
      'elektrik', 30, 5, 2900, 21900, 'arbeitsplatz', 'Elektrik', true, 130),
    (ws, 'achsvermessung', 'Achsvermessung', 'Wheel alignment',
      '3D-Achsvermessung mit Einstellung von Spur und Sturz.', '3D wheel alignment with toe and camber adjustment.',
      'fahrwerk', 60, 10, 8900, 12900, 'achsvermessung', 'Fahrwerk', true, 140),
    (ws, 'stossdaempfer', 'Stoßdämpfer erneuern (pro Achse)', 'Replace shock absorbers (per axle)',
      'Zwei neue Stoßdämpfer inklusive Material, anschließend Achsvermessung empfohlen.', 'Two new shock absorbers incl. parts; wheel alignment recommended afterwards.',
      'fahrwerk', 150, 15, 28900, 54900, 'hebebuehne', 'Fahrwerk', true, 150),
    (ws, 'zahnriemen', 'Zahnriemenwechsel inkl. Wasserpumpe', 'Timing belt incl. water pump',
      'Zahnriemensatz und Wasserpumpe nach Herstellervorgabe.', 'Timing belt kit and water pump to manufacturer spec.',
      'motor', 240, 15, 44900, 89900, 'hebebuehne', 'Motor', true, 160),
    (ws, 'auspuff', 'Auspuff-Reparatur', 'Exhaust repair',
      'Prüfung der Abgasanlage, Austausch defekter Teile nach Absprache.', 'Exhaust system check, defective parts replaced after consultation.',
      'motor', 90, 10, 11900, 39900, 'hebebuehne', 'Motor', true, 170),
    (ws, 'steinschlag', 'Steinschlag-Reparatur Frontscheibe', 'Windscreen chip repair',
      'Harzreparatur kleiner Steinschläge außerhalb des Sichtfelds.', 'Resin repair of small chips outside the driver''s field of view.',
      'karosserie', 30, 0, 6900, 9900, 'arbeitsplatz', null, true, 180);

  -- -------------------------------------------------------------------------
  -- Customers, vehicles, consents
  -- -------------------------------------------------------------------------
  for i in 1..array_length(c_names, 1) loop
    insert into customers (workshop_id, name, phone, email, preferred_language, notes)
    values (ws, c_names[i], c_phones[i], c_emails[i], c_langs[i],
            case when i = 15 then 'Fuhrparkkunde, Abrechnung monatlich auf Rechnung.' end)
    returning id into v_id;
    v_cust_ids := v_cust_ids || v_id;

    if c_emails[i] is not null then
      insert into communication_consents (workshop_id, customer_id, channel, purpose, granted_at, source, consent_version)
      values (ws, v_id, 'email', 'transactional', now() - make_interval(days => 30 + i * 7), 'website', 'de-2026-10');
    end if;
    if i % 3 = 0 then
      insert into communication_consents (workshop_id, customer_id, channel, purpose, granted_at, source, consent_version)
      values (ws, v_id, 'sms', 'marketing', now() - make_interval(days => 20 + i * 5), 'werkplan', 'de-2026-10');
    end if;
  end loop;

  for i in 1..array_length(v_makes, 1) loop
    insert into vehicles (workshop_id, customer_id, license_plate, vin, hsn, tsn, make, model, model_year,
                          first_registration, next_hu_date, mileage_km)
    values (ws, v_cust_ids[v_cust[i]], v_plates[i], demo_admin.random_vin(v_wmis[i]), v_hsns[i], v_tsns[i],
            v_makes[i], v_models[i], v_years[i],
            make_date(v_years[i], 1 + floor(random() * 12)::int, 1 + floor(random() * 28)::int),
            v_today + v_hu_offsets[i], v_kms[i])
    returning id into v_id;
    v_vehicle_ids := v_vehicle_ids || v_id;
  end loop;

  -- -------------------------------------------------------------------------
  -- Jobs: past week (done), today (in progress), next ~2 weeks (thinning out
  -- so the online booking has free slots to show).
  -- -------------------------------------------------------------------------
  for v_offset in -7..13 loop
    v_day := v_today + v_offset;
    continue when extract(isodow from v_day) > 5;

    v_attempts := case
      when v_offset <= 0 then 16
      when v_offset <= 3 then 13
      when v_offset <= 7 then 9
      else 5 end;

    for v_attempt in 1..v_attempts loop
      select s.* into v_service from services s
      where s.workshop_id = ws and s.slug = pick_slugs[1 + floor(random() * array_length(pick_slugs, 1))::int];

      v_start_local := v_day + start_slots[1 + floor(random() * array_length(start_slots, 1))::int]::time;
      v_starts := v_start_local at time zone v_tz;

      -- Must fit one opening-hours window (no crossing the lunch break).
      continue when not exists (
        select 1 from workshop_hours h
        where h.workshop_id = ws and h.weekday = extract(isodow from v_day)
          and h.open_time <= v_start_local::time
          and h.close_time >= (v_start_local + make_interval(mins => v_service.duration_minutes))::time
          and (v_start_local + make_interval(mins => v_service.duration_minutes))::date = v_day);

      v_vi := 1 + floor(random() * array_length(v_vehicle_ids, 1))::int;
      v_ci := v_cust[v_vi];

      if v_offset < 0 then
        v_status := (array['abgeholt', 'abgeholt', 'abgeholt', 'fertig', 'storniert'])[1 + floor(random() * 5)::int]::job_status;
      elsif v_offset = 0 then
        v_status := case
          when v_start_local + make_interval(mins => v_service.duration_minutes) <= v_now_local
            then (array['fertig', 'fertig', 'abgeholt'])[1 + floor(random() * 3)::int]::job_status
          when v_start_local <= v_now_local then 'in_arbeit'::job_status
          else (array['angenommen', 'angenommen', 'wartet_auf_teile'])[1 + floor(random() * 3)::int]::job_status
        end;
      else
        v_status := (array['angenommen', 'angenommen', 'angenommen', 'wartet_auf_teile'])[1 + floor(random() * 4)::int]::job_status;
      end if;

      v_source := (array['manual', 'manual', 'manual', 'manual', 'website', 'website', 'website', 'phone', 'phone', 'ai_chat'])[1 + floor(random() * 10)::int];
      v_placed := false;
      v_job_id := null;

      -- A few future jobs stay unassigned for the workload view's pool.
      if v_offset between 1 and 4 and v_unassigned_left > 0 and random() < 0.15 then
        insert into jobs (workshop_id, customer_id, vehicle_id, customer_name, customer_phone,
                          vehicle_make, vehicle_model, license_plate, vehicle_hsn, vehicle_tsn, mileage_km,
                          service_type, service_label, date, slot, starts_at, duration_minutes, buffer_minutes,
                          status, source, created_by_ai, notes)
        values (ws, v_cust_ids[v_ci], v_vehicle_ids[v_vi], c_names[v_ci], c_phones[v_ci],
                v_makes[v_vi], v_models[v_vi], v_plates[v_vi], v_hsns[v_vi], v_tsns[v_vi], v_kms[v_vi],
                v_service.slug, v_service.name_de, v_day, to_char(v_start_local, 'HH24:MI'), v_starts,
                v_service.duration_minutes, v_service.buffer_minutes,
                'angenommen', v_source, v_source = 'ai_chat',
                job_notes[1 + floor(random() * array_length(job_notes, 1))::int])
        returning id into v_job_id;
        v_unassigned_left := v_unassigned_left - 1;
        v_placed := true;
      else
        <<mechanics_loop>>
        for v_mech in
          select m.id from mechanics m
          where m.workshop_id = ws and m.active
            and (v_service.required_skill is null or v_service.required_skill = any (m.skills))
            and exists (
              select 1 from mechanic_shifts sh
              where sh.mechanic_id = m.id and sh.weekday = extract(isodow from v_day)
                and sh.start_time <= v_start_local::time
                and sh.end_time >= (v_start_local + make_interval(mins => v_service.duration_minutes))::time)
            and not exists (
              select 1 from mechanic_absences a
              where a.mechanic_id = m.id and v_day between a.starts_on and a.ends_on)
          order by random()
        loop
          for v_bay in
            select b.id from bays b
            where b.workshop_id = ws and b.active and b.bay_type = v_service.required_bay_type
            order by random()
          loop
            begin
              insert into jobs (workshop_id, customer_id, vehicle_id, customer_name, customer_phone,
                                vehicle_make, vehicle_model, license_plate, vehicle_hsn, vehicle_tsn, mileage_km,
                                service_type, service_label, date, slot, starts_at, duration_minutes, buffer_minutes,
                                status, mechanic_id, bay_id, source, created_by_ai, notes)
              values (ws, v_cust_ids[v_ci], v_vehicle_ids[v_vi], c_names[v_ci], c_phones[v_ci],
                      v_makes[v_vi], v_models[v_vi], v_plates[v_vi], v_hsns[v_vi], v_tsns[v_vi], v_kms[v_vi],
                      v_service.slug, v_service.name_de, v_day, to_char(v_start_local, 'HH24:MI'), v_starts,
                      v_service.duration_minutes, v_service.buffer_minutes,
                      v_status, v_mech.id, v_bay.id, v_source, v_source = 'ai_chat',
                      case when random() < 0.25 then job_notes[1 + floor(random() * array_length(job_notes, 1))::int] end)
              returning id into v_job_id;
              v_placed := true;
              exit mechanics_loop;
            exception when exclusion_violation then
              -- Mechanic or bay busy at that time: try the next combination.
              null;
            end;
          end loop;
        end loop;
      end if;

      if v_placed then
        insert into job_services (job_id, service_id, workshop_id, duration_minutes, price_min_cents, price_max_cents)
        values (v_job_id, v_service.id, ws, v_service.duration_minutes, v_service.price_min_cents, v_service.price_max_cents);
        v_jobs := v_jobs + 1;
      end if;
    end loop;
  end loop;

  -- Parts: always for jobs waiting on parts, sometimes for the rest.
  for v_job in
    select j.id, j.status, j.date, s.category
    from jobs j join services s on s.workshop_id = j.workshop_id and s.slug = j.service_type
    where j.workshop_id = ws and j.status <> 'storniert'
  loop
    continue when v_job.status <> 'wartet_auf_teile' and random() < 0.6;
    v_parts := parts_by_category -> v_job.category;
    for i in 1..(1 + floor(random() * least(3, jsonb_array_length(v_parts)))::int) loop
      insert into job_parts (job_id, name, status, eta_date)
      select v_job.id, v_parts ->> floor(random() * jsonb_array_length(v_parts))::int, p.st,
             case when p.st <> 'geliefert' then greatest(v_today, v_job.date) + 1 + floor(random() * 4)::int end
      from (select case
              when v_job.status = 'wartet_auf_teile' then (array['benoetigt', 'bestellt'])[1 + floor(random() * 2)::int]
              when v_job.date < v_today then 'geliefert'
              else (array['bestellt', 'geliefert', 'geliefert'])[1 + floor(random() * 3)::int]
            end::part_status as st) p;
    end loop;
  end loop;

  -- Open booking requests for the inbox (phone/website requests in
  -- 'request' mode or handed off by the AI assistant).
  for i in 1..3 loop
    v_day := v_today + 1 + i;
    while extract(isodow from v_day) > 5 loop v_day := v_day + 1; end loop;
    v_vi := (array[11, 19, 24])[i];
    v_ci := v_cust[v_vi];
    select s.* into v_service from services s
    where s.workshop_id = ws and s.slug = (array['inspektion', 'reifenwechsel', 'klimaservice'])[i];
    v_start_local := v_day + (array['09:00', '10:30', '14:00'])[i]::time;
    insert into booking_requests (workshop_id, service_id, customer_id, vehicle_id, customer_name, phone, email,
                                  vehicle_make, vehicle_model, license_plate, vehicle_hsn, vehicle_tsn, mileage_km,
                                  service_type, requested_date, requested_slot, starts_at, duration_min,
                                  note, status, source, preferred_language)
    values (ws, v_service.id, v_cust_ids[v_ci], v_vehicle_ids[v_vi], c_names[v_ci], c_phones[v_ci], c_emails[v_ci],
            v_makes[v_vi], v_models[v_vi], v_plates[v_vi], v_hsns[v_vi], v_tsns[v_vi], v_kms[v_vi],
            v_service.slug, v_day, to_char(v_start_local, 'HH24:MI'), v_start_local at time zone v_tz,
            v_service.duration_minutes,
            (array['Bitte auch die Bremsen kurz ansehen, es quietscht beim Anfahren.',
                   'Winterreifen sind im Kofferraum.',
                   'Klimaanlage kühlt kaum noch.'])[i],
            'neu', (array['website', 'phone', 'website'])[i], c_langs[v_ci]);
    v_requests := v_requests + 1;
  end loop;

  return query select v_jobs, array_length(v_cust_ids, 1), v_requests;
end;
$$;

revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;
revoke all on function demo_admin.random_vin(text) from public, anon, authenticated;

-- Daily at 02:00 UTC (03:00/04:00 Europe/Berlin).
select cron.unschedule(jobid) from cron.job where jobname = 'werkplan-demo-reset';
select cron.schedule('werkplan-demo-reset', '0 2 * * *', 'select demo_admin.reset_werkplan_demo()');

select * from demo_admin.reset_werkplan_demo();
