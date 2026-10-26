-- Daily public-demo reset for WerkPlan + the booking site.
--
-- Apply manually in the Supabase SQL editor (not part of the Drizzle journal).
-- SQL port of lib/db/seed-data.ts seedDatabase(), except mechanics are kept
-- (read-only in the app) and only seeded when the table is empty. Wipes
-- visitor-entered booking requests and jobs so personal data typed into the
-- public demo never lingers for more than a day.
--
-- The pre-demo state is preserved in schema archive_20261026 and in git
-- (tag pre-demo-2026-10-26, branch real-project).

create schema if not exists demo_admin;
revoke all on schema demo_admin from public, anon, authenticated;

create or replace function demo_admin.reset_werkplan_demo()
returns table (jobs int, parts int, booking_requests int)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  today date := (now() at time zone 'Europe/Berlin')::date;
  customers text[] := array['Thomas Bergmann','Petra Schmidt','Michael Wagner','Anna Hoffmann','Stefan Klein','Julia Neumann','Markus Becker','Sandra Vogel','Frank Lehmann','Nicole Brandt','Dirk Schuster','Katrin Weiß','Oliver Pape','Melanie Krause','Andreas Sommer','Birgit Hartmann','Kai Zimmermann','Claudia Berger','Jürgen Albrecht','Ines Kaiser'];
  v_makes text[] := array['VW','VW','BMW','Mercedes-Benz','Audi','Opel','Škoda','Ford','Renault','Seat'];
  v_models text[] := array['Golf','Passat','3er','C-Klasse','A4','Astra','Octavia','Focus','Clio','Leon'];
  -- Same entries as lib/domain/vehicle-lookup.ts (HSN/TSN demo table).
  k_hsn text[] := array['0603','0603','0005','0005','1313','1313','0588','0035','8566','7107','1004'];
  k_tsn text[] := array['AGV','ACJ','ASN','APT','AWB','AJL','ABA','AVZ','ABC','ABD','ABE'];
  k_makes text[] := array['Volkswagen','Volkswagen','BMW','BMW','Mercedes-Benz','Mercedes-Benz','Audi','Opel','Ford','Škoda','Renault'];
  k_models text[] := array['Golf VII','Passat B8','3er (F30)','1er (F20)','C-Klasse (W205)','A-Klasse (W177)','A4 (B9)','Astra K','Focus (Mk4)','Octavia (5E)','Clio V'];
  -- Same slugs, labels and durations as lib/domain/services.ts.
  s_ids text[] := array['oelwechsel','inspektion','reifenwechsel','bremsen-check','hu-au-vorbereitung','klimaservice'];
  s_labels text[] := array['Ölwechsel','Inspektion','Reifenwechsel','Bremsen-Check','HU/AU-Vorbereitung','Klimaservice'];
  s_durations int[] := array[30,90,30,20,60,45];
  slots text[] := array['08:00','08:30','09:00','09:30','10:00','10:30','11:00','11:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30'];
  parts_catalog text[] := array['Ölfilter','Bremsbeläge vorne','Bremsscheiben','Zündkerzen','Luftfilter','Innenraumfilter','Keilrippenriemen','Stoßdämpfer','Reifen 205/55 R16','Kühlmittel','Klimaanlagen-Kompressor'];
  notes text[] := array['Kunde wünscht Rückruf vor Abholung.','Fahrzeug wird per Ersatzwagen abgeholt.','Vorschäden an der Stoßstange dokumentiert.','Kundin bringt Winterreifen selbst mit.'];
  request_slots text[] := array['09:00','10:30','14:00'];
  mech_ids uuid[];
  d date; off int; n int; i int; k int; v int; si int;
  used text[]; slot text; guard int; st job_status; pst part_status;
  job_count int := 0; part_count int := 0;
  job record;
begin
  delete from job_parts;
  delete from jobs;
  delete from booking_requests;

  if not exists (select 1 from mechanics) then
    insert into mechanics (name, initials, color_hex, skills, daily_capacity_hours) values
      ('Markus Fischer','MF','#2563eb',array['Motor','Elektrik'],8),
      ('Sabine Krüger','SK','#16a34a',array['Reifen','Bremsen'],8),
      ('Jonas Wittmann','JW','#c026d3',array['Elektrik','Klimaservice'],8),
      ('Deniz Aydın','DA','#ea580c',array['Motor','Reifen','HU/AU'],6);
  end if;
  select array_agg(id) into mech_ids from mechanics;

  for off in -7..7 loop
    d := today + off;
    continue when extract(isodow from d) in (6, 7); -- Mon–Fri only
    n := 2 + floor(random() * 3)::int;
    used := array[]::text[];
    for i in 1..n loop
      slot := slots[1 + floor(random() * 16)::int];
      guard := 0;
      while slot = any(used) and guard < 10 loop
        slot := slots[1 + floor(random() * 16)::int];
        guard := guard + 1;
      end loop;
      used := used || slot;
      si := 1 + floor(random() * 6)::int;
      if d < today then
        st := (array['fertig','abgeholt','abgeholt'])[1 + floor(random() * 3)::int]::job_status;
      elsif d = today then
        st := (array['angenommen','in_arbeit','in_arbeit','wartet_auf_teile','fertig'])[1 + floor(random() * 5)::int]::job_status;
      else
        st := (array['angenommen','angenommen','wartet_auf_teile'])[1 + floor(random() * 3)::int]::job_status;
      end if;
      -- ~40% of jobs use a vehicle from the HSN/TSN demo table.
      k := case when random() < 0.4 then 1 + floor(random() * 11)::int end;
      v := 1 + floor(random() * 10)::int;
      insert into jobs (customer_name, customer_phone, vehicle_make, vehicle_model, vehicle_hsn, vehicle_tsn,
                        mileage_km, license_plate, service_type, service_label, date, slot, duration_minutes,
                        status, mechanic_id, notes)
      values (
        customers[1 + floor(random() * 20)::int],
        '01' || (50 + floor(random() * 30)::int) || ' ' || (1000000 + floor(random() * 9000000)::int),
        coalesce(k_makes[k], v_makes[v]), coalesce(k_models[k], v_models[v]), k_hsn[k], k_tsn[k],
        case when random() < 0.85 then 8000 + floor(random() * 202001)::int end,
        'BS-' || chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) || ' ' || (10 + floor(random() * 990)::int),
        s_ids[si], s_labels[si], d, slot, s_durations[si], st,
        case when random() < 0.15 then null else mech_ids[1 + floor(random() * array_length(mech_ids, 1))::int] end,
        case when random() < 0.25 then notes[1 + floor(random() * 4)::int] end
      );
      job_count := job_count + 1;
    end loop;
  end loop;

  for job in select id from jobs loop
    continue when random() < 0.5;
    for i in 1..(1 + floor(random() * 4)::int) loop
      pst := (array['benoetigt','bestellt','geliefert'])[1 + floor(random() * 3)::int]::part_status;
      insert into job_parts (job_id, name, status, eta_date)
      values (job.id, parts_catalog[1 + floor(random() * 11)::int], pst,
              case when pst <> 'geliefert' then today + 1 + floor(random() * 6)::int end);
      part_count := part_count + 1;
    end loop;
  end loop;

  for i in 1..3 loop
    si := 1 + floor(random() * 6)::int;
    v := 1 + floor(random() * 10)::int;
    d := today + 1 + floor(random() * 5)::int;
    while extract(isodow from d) in (6, 7) loop d := d + 1; end loop; -- weekdays only, like the booking site
    insert into booking_requests (customer_name, phone, email, vehicle_make, vehicle_model, license_plate,
                                  mileage_km, service_type, requested_date, requested_slot, duration_min,
                                  note, status, source)
    values (
      customers[1 + floor(random() * 20)::int],
      '01' || (50 + floor(random() * 30)::int) || ' ' || (1000000 + floor(random() * 9000000)::int),
      'kunde@example.com', v_makes[v], v_models[v],
      'BS-' || chr(65 + floor(random() * 26)::int) || chr(65 + floor(random() * 26)::int) || ' ' || (10 + floor(random() * 990)::int),
      15000 + floor(random() * 165001)::int, s_ids[si], d, request_slots[i], s_durations[si],
      case when random() < 0.5 then 'Bitte um kurze Rückmeldung, danke!' end, 'neu', 'website'
    );
  end loop;

  return query select job_count, part_count, 3;
end;
$$;

revoke all on function demo_admin.reset_werkplan_demo() from public, anon, authenticated;

-- Daily at 02:00 UTC (03:00/04:00 Europe/Berlin). Re-running this file
-- replaces the existing schedule with the same name.
select cron.schedule('werkplan-demo-reset', '0 2 * * *', 'select demo_admin.reset_werkplan_demo()');

-- Run once now so the demo starts from clean data.
select * from demo_admin.reset_werkplan_demo();
