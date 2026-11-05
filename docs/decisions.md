# Architekturentscheidungen

Kurzprotokoll der Entscheidungen für die AI- und Automatisierungsplattform
(Autowerkstatt-Website, WerkPlan, WerkPlan Mobile). Neueste unten.

---

## 1. Ein Schema, eine Migrationsquelle: `werkplan/supabase/migrations`

**Kontext.** Drei Repos teilen ein Supabase-Projekt. Bisher gab es Drizzle-Migrationen
(WerkPlan), SQL-Dateien der Website und ein loses Policy-Skript der App; der
drizzle-kit-Journal stimmte nicht mit der Datenbank überein.

**Entscheidung.** Das Schema gehört WerkPlan. Änderungen nur als Datei in
`supabase/migrations/`, angewendet mit `npm run db:push` (Supabase CLI). Die bereits
angewendete Historie wurde 1:1 aus `supabase_migrations.schema_migrations` gespiegelt.
Drizzle bleibt reiner Query-Builder; `lib/db/schema.ts` wird von Hand nachgezogen.
Die Migrationsdateien der Website sind eingefroren.

**Folge.** Keine manuellen Änderungen in der Produktion; ein Repo zeigt den Stand der DB.

## 2. Mandantenfähigkeit über `workshop_id` + `workshop_members`

Jede fachliche Tabelle hat `workshop_id`. Wer zu welcher Werkstatt gehört, steht in
`workshop_members` (Rolle `owner`/`meister`/`mechanic`, optional `mechanic_id`). Die
Env-Allowlist `WERKPLAN_STAFF_USER_IDS` entfällt. RLS-Hilfsfunktionen
(`private.is_workshop_member`, `private.has_workshop_role`, `private.current_mechanic_id`)
liegen in einem nicht exponierten Schema `private`.

## 3. Zwei Zugriffspfade, eine Isolationsregel

- **WerkPlan-Server** nutzt eine privilegierte Drizzle-Verbindung (umgeht RLS). Isolation
  erzwingt `getStaffScope()`: jede Repository-Abfrage filtert nach der `workshopId` des
  angemeldeten Mitglieds.
- **Supabase-Client-Pfade** (Mobile-App, künftig Edge Functions im Nutzerkontext) laufen
  als `authenticated` durch RLS. `anon` hat auf keine Tabelle Zugriff.
- Mechaniker dürfen eigene Aufträge ändern (Status, Notiz, Teile); Verschieben/Zuweisen
  verhindert der Trigger `jobs_a_guard_member_update` auch dann, wenn RLS das Update erlaubt.

**Verworfen:** `SET LOCAL ROLE authenticated` + JWT-Claims pro Transaktion für die
Server-Verbindung — sicherer, aber teurer am Pooler und invasiv; für später vorgemerkt.

## 4. Doppelbuchungen schließt die Datenbank aus

`jobs` hat `starts_at`/`ends_at`/`blocked_until` (inkl. Puffer) und eine generierte
`time_range`. Exclusion-Constraints (`btree_gist`) verbieten überlappende Zeiträume je
Mechaniker und je Arbeitsplatz (außer `storniert`). Damit sind Rennen zwischen Website,
AI-Agent, Mobile und Meister ausgeschlossen, egal welcher Client schreibt.
`date`/`slot` bleiben als lokale Spiegel (Trigger) für bestehende Leser.

## 5. Slot-Engine als reine TypeScript-Funktion

`lib/scheduling/engine.ts` berechnet freie Starts aus einem einmal geladenen Kontext
(Öffnungszeiten, Schließtage, Schichten, Abwesenheiten, Qualifikationen, Arbeitsplatztypen,
belegte Zeiträume, Vorlauf, Horizont). Rein und testbar (`npm test`), ohne DB.
`bookAppointment()` prüft den Slot erneut und probiert die Optionen (Mechaniker × Platz) in
Savepoints; verliert es gegen eine parallele Buchung (SQLSTATE 23P01), nimmt es die nächste
Option, sonst `SlotUnavailableError` → der Kunde bekommt Alternativen.

**Vereinfachungen.** Ein Auftrag passt in ein Öffnungszeitfenster (keine Pausenüberbrückung;
längere Arbeiten plant der Meister manuell). Ein Mechaniker erledigt den ganzen Auftrag und
braucht alle Qualifikationen. Bei kombinierten Leistungen wird der „stärkste“ Platztyp
gewählt (Hebebühne > Achsmessstand > Reifenmontage > Arbeitsplatz).

**Verworfen:** Slot-Berechnung als PL/pgSQL-Funktion — überall aufrufbar, aber schwer zu
testen und weiterzuentwickeln.

## 6. WerkPlan ist das Backend der Plattform

Die Website hat keinen Datenbankzugang mehr. Sie ruft `GET /api/public/v1/workshop`,
`GET /slots` und `POST /bookings` mit einem Website-Schlüssel pro Werkstatt auf
(`Authorization: Bearer wp_live_…`, gespeichert nur als SHA-256). Der Schlüssel identifiziert
den Mandanten. AI-Chat (Phase 2) und Telefonagent (Phase 6) nutzen dieselben Funktionen, damit
alle Kanäle nach denselben Regeln buchen. Der Tarif „Nur Website“ nutzt dieses Backend ohne
WerkPlan-Oberfläche.

## 7. Rate-Limits in Postgres

Serverless-Instanzen teilen keinen Speicher. `private.rate_limit_hit(bucket, window)` zählt
atomar per Upsert (Fixed Window); Schlüssel = Werkstatt + Endnutzer-IP (von der Website nach
Schlüsselprüfung weitergereicht). Täglich räumt ein pg_cron-Job auf.

## 8. Tarife und Feature-Flags

`workshops.plan` (`site_only | basic | pro | ai`) liefert Standard-Features
(`lib/domain/features.ts`); `workshop_features` überschreibt pro Werkstatt in beide Richtungen.
UI blendet aus, Server-Actions/APIs lehnen ab (`authenticateSite(request, feature)`).
Werkstätten ohne `werkplan_dashboard` sehen statt des Dashboards einen Hinweis.

## 9. Buchungsmodus pro Werkstatt

`booking_mode = instant` bucht online sofort verbindlich (Mechaniker und Platz reserviert,
Kanaldatensatz `booking_requests.status = 'gebucht'`). `request` legt nur eine Anfrage an,
nachdem der Slot geprüft wurde; der Meister nimmt an (dann mit automatischer Zuweisung) oder
lehnt ab. Die Demo-Werkstatt bucht sofort.

## 10. Einwilligungen und Sprache am Kunden

`communication_consents` speichert Kanal, Zweck (`transactional`/`marketing`), Zeitpunkt,
Quelle und Textversion; Widerruf setzt `revoked_at`. `customers.preferred_language` steuert
alle Folgekommunikation. Interne Daten bleiben deutsch.

## 11. Ein Seed für Entwicklung und nächtlichen Reset

`demo_admin.reset_werkplan_demo()` (SQL) erzeugt deterministisch (`setseed`) die Demo-Werkstatt
relativ zu „heute“ und hält dabei dieselben Regeln ein wie die Engine (die Exclusion-Constraints
weisen Überschneidungen ab). `npm run db:seed` und pg_cron (02:00 UTC) rufen dieselbe Funktion
auf; Mechaniker behalten feste IDs, damit Mobile-Logins erhalten bleiben.

## 12. Mobile nimmt Anfragen vorerst ohne Engine an

Die App spricht direkt mit Supabase (RLS) und hat keinen Zugriff auf die TypeScript-Engine.
Angenommene Anfragen landen unzugewiesen im Pool; die DB verhindert trotzdem Überschneidungen,
sobald ein Mechaniker gesetzt wird. Mit der Mobile-API in Phase 4 (Befunde, Sprachnotizen)
nimmt auch die App über WerkPlan an.

---

## 13. Der KI-Assistent läuft in WerkPlan, nicht auf der Website

`lib/ai/` (Modellzugang, Werkzeuge, Prompt, Ablauf, Audit) lebt im Backend; die
Website reicht Nachrichten nur über `/api/chat` → `POST /api/public/v1/chat`
durch. Die Werkzeuge rufen dieselbe Slot-Engine und denselben Buchungsservice
wie die Online-Buchung auf, also gelten für Chat, Formular und später Telefon
dieselben Regeln. API-Schlüssel bleiben serverseitig.

## 14. Gesprächsverlauf: nur anhängen, exakt wiederholen

`ai_messages.content` speichert die Inhaltsblöcke der Messages API unverändert
(auch Thinking-, Fallback- und Tool-Blöcke) und schickt sie im nächsten Zug
genau so zurück. Spätere Bearbeitungen der Historie würden Thinking-Blöcke
entwerten (Preserved Thinking). Ein durch `max_tokens` abgeschnittener
`tool_use` wird nicht gespeichert, weil ihm das Ergebnis fehlen würde.

## 15. Datenverarbeitung in der EU

Die erste Anthropic-API bietet bei `inference_geo` nur `us` und `global`, also
keine EU-Region. Deshalb ist das Modell hinter `ChatModel` gekapselt: Für eine
Werkstatt mit strikter EU-Anforderung kommt eine Implementierung über Amazon
Bedrock (eu-central-1) oder Google Vertex AI (europe-west) dazu, ohne den Rest
zu ändern. Bis dahin: Datenminimierung im Prompt (nur die laufende
Kundennachricht, keine fremden Kundendaten, keine Abfrage bestehender
Buchungen), PII-Maskierung im Audit-Log, Löschung der Verläufe nach 90 Tagen,
Hinweis im Widget vor dem ersten Satz.

## 16. Grenzen des Assistenten werden im Code erzwungen, nicht nur im Prompt

Der Prompt verbietet erfundene Leistungen, Preise und Zeiten; der Server prüft
trotzdem: Leistungs-IDs gegen den Katalog, Startzeit gegen die Slot-Engine,
`customer_confirmed` muss `true` sein, Übergabe braucht Telefon oder E-Mail.
Werkzeugeingaben laufen durch zod; Fehler gehen als `is_error` an das Modell.
Grenzen pro Zug (6 Werkzeugrunden), pro Gespräch (30 Nachrichten), pro IP und
pro Werkstatt und Tag (Kostenbremse).

## 17. Offline-Modell statt Mock-KI

Ohne `ANTHROPIC_API_KEY` antwortet ein Offline-Modell, das ehrlich sagt, dass
es nicht verbunden ist, und auf Formular und Telefon verweist. Eine
regelbasierte „Fake-KI“ würde Kunden täuschen. Tests nutzen ein Skript-Modell
mit festgelegten Werkzeugaufrufen.

## 18. Überlappungs-Deadlocks zählen als vergebener Termin

Zwei gleichzeitige Buchungen mit überlappenden Zeiträumen können im
Exclusion-Constraint aufeinander warten; Postgres bricht eine davon mit
`40P01` ab. `bookAppointment()` behandelt das wie `23P01` und versucht die
nächste Option. Gefunden durch den Integrationstest.

---

## 19. Ein Postausgang für alles: `notifications` als Outbox und Versandlog

Jede Kundennachricht ist eine Zeile mit `dedupe_key` (eindeutig pro Werkstatt),
z. B. `confirmation:<job>`, `reminder:<job>:<startzeit>`, `hu:<fahrzeug>:<datum>`.
Einreihen ist damit idempotent – egal wie oft ein Trigger oder eine Kampagne
läuft. Eingereiht wird ohne Kanal und Text; der Dispatcher entscheidet beim
Versand (Kanal, Einwilligung, Sprache, aktueller Termin) und speichert, was
tatsächlich rausging. So zeigt der Postausgang die echte Nachricht, und eine
Erinnerung für einen inzwischen verschobenen Termin wird verworfen statt
falsch versendet.

**Verworfen:** Text beim Einreihen rendern – veraltet, sobald sich der Termin
ändert, und Übersetzungen würden in Datenbank-Triggern gebraucht.

## 20. Termin-Ereignisse kommen aus Datenbank-Triggern

Die Mobile-App schreibt direkt per RLS in `jobs`, ohne Server-Code. Damit
„Fertig“ in der App genauso eine SMS auslöst wie im Dashboard, reihen
Trigger auf `jobs` die Ereignisse ein (Buchung, Verschiebung, Storno,
Annahme, Fertig, Abgeholt). Server-Aktionen rufen danach `dispatchSoon()` für
sofortigen Versand; pg_cron prüft jede Minute und weckt WerkPlan per pg_net
nur, wenn etwas fällig ist. URL und Geheimnis liegen in Supabase Vault
(`scripts/set-cron-secrets.ts`), nicht in Migrationen. Demo-Reset und
Massenimporte setzen `werkplan.suppress_notifications`.

## 21. Kanäle hinter Adaptern, Demo immer simuliert

E-Mail (Resend), SMS (Twilio) und WhatsApp (Meta Cloud API) sind Adapter
hinter einem Interface, per `fetch` ohne SDK. Echter Versand nur, wenn die
Werkstatt `deliveryMode = live` hat **und** der Anbieter konfiguriert ist;
sonst nimmt der Mock-Adapter die Nachricht an und der Postausgang zeigt sie
als „Simuliert“. Die Demo-Werkstatt wird bei jedem Reset auf `mock` gesetzt
(Test prüft das), damit erfundene Demo-Nummern nie angeschrieben werden.
Dauerhafte Fehler (4xx) werden nicht wiederholt, sonst bis zu 5 Versuche mit
Backoff 2–16 Minuten.

## 22. Einwilligung pro Kanal und Zweck, Abmeldung pro Kanal

Termin-E-Mails laufen als Vertragsabwicklung (Art. 6 Abs. 1 lit. b DSGVO)
ohne gesonderte Einwilligung; SMS/WhatsApp brauchen die Einwilligung aus der
Buchung, Kampagnen eine Werbe-Einwilligung für genau diesen Kanal (Art. 6
Abs. 1 lit. a DSGVO, § 7 UWG). Der Abmeldelink in jeder Nachricht sperrt den
Kanal (`customers.opted_out_channels`) und widerruft alle Einwilligungen
darauf mit Zeitstempel; eine neue Einwilligung bei einer späteren Buchung
hebt die Sperre auf. E-Mails tragen `List-Unsubscribe` + One-Click-POST (RFC
8058); die Seite selbst verlangt einen Klick, damit Link-Scanner niemanden
abmelden. Ruhezeiten (Standard 20–8 Uhr) gelten für Erinnerungen,
Bewertungsanfragen und Kampagnen, nicht für Bestätigungen und Statusmeldungen.

## 23. Kundenlinks ohne Login: kompakte signierte Tokens

Termin verwalten, abmelden und Klick-Tracking nutzen ein binäres Token
(Art, UUID, Ablauf, Kanal + 12 Byte HMAC-SHA256, Base64url, 46 Zeichen –
passt in eine SMS). Nichts wird gespeichert; `LINK_SIGNING_SECRET` zu
wechseln entwertet alle Links. Terminlinks gelten bis einen Tag nach dem
Termin, Abmeldelinks zwei Jahre. Absagen und Verschieben sind online nur
außerhalb der kostenfreien Stornofrist der Werkstatt und vor der Annahme
des Fahrzeugs möglich; das Verschieben nutzt dieselbe Slot-Engine
(`moveAppointment`) und behält wenn möglich den Mechaniker.

## 24. Vorlagen auf Deutsch und Englisch, andere Sprachen per KI übersetzt

Eingebaute Vorlagen gibt es auf DE/EN, die Werkstatt kann jede überschreiben.
Für andere Kundensprachen übersetzt Claude die **Vorlage** (mit Platzhaltern),
nicht die fertige Nachricht – es verlassen also keine Kundendaten das System.
Platzhalterwerte sind sprachneutral (Namen, Kennzeichen, per `Intl`
formatierte Daten, Links). Eine Übersetzung, die einen Platzhalter verliert
oder erfindet, wird verworfen (Rückfall Englisch). Ergebnisse werden pro
Werkstatt und Quelltext-Hash gecacht; jede Übersetzung steht im
`ai_audit_log`. Funktion `ai_translation` (Tarife AI und „Nur Website“).

## 25. Kampagnen sind Abfragen plus Dedupe, keine Listen

HU (`vehicles.next_hu_date` im Vorlauf), Reifen (Saisonfenster Frühjahr/
Herbst, ohne Kunden mit Reifentermin in dieser Saison) und Inspektion (Zeit
seit `vehicles.last_service_date` oder geschätzte Kilometer seit
`last_service_km`; ohne Historie wird niemand angeschrieben). Ein Lauf
reiht nur erreichbare Kunden ein (Werbe-Einwilligung auf einem
Kampagnenkanal); der Dedupe-Schlüssel pro Anlass macht täglichen Lauf und
„Jetzt senden“ gefahrlos. „Gebucht“ zählt nur Buchungen der passenden
Leistung innerhalb von 30 Tagen nach der Nachricht; der Umsatz ist die
Untergrenze aus den Katalogpreisen.

## 26. Serviceheft am Fahrzeug

`vehicles.last_service_date` / `last_service_km` werden beim Abschluss eines
Inspektions- oder Ölwechsel-Auftrags (Status „Fertig“) per Trigger
aktualisiert. Kilometerschätzung: tatsächliche Fahrleistung zwischen letzter
Inspektion und letztem bekannten Stand, sonst 13.000 km/Jahr.

---

## 27. Spracherkennung hinter einem Adapter, OpenAI-kompatibel

Sprachnotizen der Mechaniker laufen über `lib/ai/speech` (`SpeechToText`). Die
echte Implementierung spricht die OpenAI-kompatible Schnittstelle
`/audio/transcriptions` (`STT_API_URL`, `STT_API_KEY`, `STT_MODEL`) – das bieten
OpenAI, Azure OpenAI und selbst betriebene Whisper-Server (z. B. in einem
EU-Rechenzentrum). Ohne Schlüssel liefert der Mock einen fest hinterlegten
Demo-Satz, der überall als „Transkription simuliert“ markiert ist.

## 28. Mobile-API mit Supabase-JWT, Medien im privaten Storage

`/api/mobile/v1/*` prüft das Supabase-Zugriffstoken der App und lädt die
Mitgliedschaft wie das Dashboard (gleiche Isolation, Mechaniker nur eigene
Aufträge). Fotos und Sprachnotizen landen im privaten Bucket
`inspection-media` unter `<workshop_id>/…`; schreiben darf nur der Server
(`SUPABASE_SERVICE_ROLE_KEY`, nur serverseitig), lesen Mitglieder per RLS auf
`storage.objects`. Kunden sehen Fotos nur über kurzlebige signierte URLs.
Demo-Fotos sind Platzhalter unter `/demo-media` (Pfad `demo/…`). Die App nimmt
Anfragen jetzt über `POST /booking-requests/:id/accept` mit der Slot-Engine an
(erfüllt Entscheidung 12).

## 29. Freigabe pro Befund, Entscheidung am Auftrag

Befunde haben Dringlichkeit rot/gelb/grün; grün ist nur Hinweis ohne
Entscheidung. Die KI schreibt den Kundentext in der Kundensprache plus deutsche
Kontrollfassung und schlägt eine Katalogleistung vor; den Preis setzt der
Server aus dem Katalog, der Meister kann ihn ändern. Die Entscheidung des
Kunden steht am Befund (`approved`/`declined` + Zeitstempel) und als Zeile in
der Auftragsnotiz. Freigegebene Arbeiten verlängern den Termin **nicht**
automatisch (keine `job_services`-Zeile), weil das die Planung anderer Aufträge
verschieben könnte – der Meister plant sie bewusst ein.

## 30. expo-audio statt expo-av

SDK 54 empfiehlt `expo-audio` (expo-av ist abgekündigt); beide laufen in Expo
Go. `expo-asset` ist direkt auf die SDK-54-Version gepinnt, weil `expo-audio`
sonst eine zu neue Version nachzieht und der Bundle-Build bricht.

## 31. Fahrzeugschein-Scan: nur Fahrzeugdaten, Bestätigung durch den Menschen

Claude Vision liest aus der Zulassungsbescheinigung Teil I ausschließlich
Fahrzeugfelder (A, B, 2.1, 2.2, D.1, D.3, E, ggf. HU); Halter und Anschrift
werden weder angefragt noch gespeichert. Der Server prüft jedes Feld gegen das
amtliche Format (FIN 17 Zeichen ohne I/O/Q, HSN 4 Ziffern, TSN 3 Zeichen,
ISO-Datum) und verwirft Unpassendes statt zu raten. Auf ein Fahrzeug gelangt
nur, was ein Mensch im Formular gesehen und gespeichert hat (`confirmed`).
Ohne Modellzugang meldet die Oberfläche ehrlich „von Hand eintragen“.

## 32. Aufbewahrung von Dokumentbildern per Storage-API

Bilder liegen im privaten Bucket `documents` (Lesen nur Owner/Meister per
RLS). Unbestätigte Scans werden nach 24 h gelöscht, bestätigte nach
`settings.documents.retentionDays` (Standard 30). Weil Supabase das Löschen
aus `storage.objects` per SQL sperrt, ruft pg_cron täglich
`/api/internal/retention/run` (Vault-Secret wie Entscheidung 20); die
extrahierten Felder bleiben am Scan, das Bild nicht.

## 33. Kostenvoranschlag: Katalog als einzige Preisquelle, PDF ohne Browser

Die KI wählt nur Leistungen und Mengen aus dem Katalog; Preis (Obergrenze der
Spanne – ein Kostenvoranschlag soll später nicht unterboten werden müssen) und
Dauer setzt der Server. Freie Positionen (Teile) fügt der Meister hinzu.
Nummern `KV-<Jahr>-<laufend>` je Werkstatt. Das PDF erzeugt `pdf-lib` mit
Standardschrift serverseitig; Zeichen außerhalb WinAnsi werden
transliteriert (z. B. „ı“ → „i“). Hinweis auf Unverbindlichkeit nach § 649 BGB.

## 34. Telefonagent: ein Ablauf, austauschbarer Sprachanbieter

`lib/phone/agent.ts` führt das Gespräch (Begrüßung mit KI-Hinweis, Werkzeuge,
Sprachwechsel, Weiterleitung, Zusammenfassung); Anbieter übersetzen nur ihr
Format. Echt: Twilio Programmable Voice per TwiML (`<Gather input="speech">`
+ `<Say>`), Anfragen per `X-Twilio-Signature` geprüft, Werkstatt über die
angerufene Nummer (`settings.phone.number`). Mock: der Simulator in WerkPlan
schickt Text an `/api/phone/v1/mock/voice` und durchläuft exakt denselben
Ablauf. Ein Anruf ist ein `ai_conversations`-Eintrag mit Kanal `phone` plus
`phone_calls` – Transkript, Rückrufwünsche und KI-Kennzeichen am Auftrag
funktionieren damit wie beim Chat. Die Begrüßung (vor dem ersten Satz des
Anrufers) steht im Transkript, aber nicht im Modellverlauf.

**Verworfen:** Vapi/Retell als Komplettplattform – schneller, aber Werkzeuge,
Prompt und Audit lägen beim Anbieter statt in `lib/ai/`.

## 35. Bestehende Termine nur für die eigene Rufnummer

Der Chat sieht keine bestehenden Buchungen (Entscheidung 15). Am Telefon darf
der Agent Termine finden und verschieben, aber nur, wenn Kennzeichen **und**
Anrufernummer zum Auftrag passen (`find_booking`); verschoben werden nur so
gefundene Aufträge (`phone_calls.verified_job_ids`) über dieselbe
`moveAppointment`-Logik wie der Kundenlink. Absagen am Telefon gibt es nicht –
der Agent nimmt eine Nachricht auf. Unterdrückte Nummer → keine Terminsuche.

## 36. Direktnachrichten ohne Kundendatensatz

`phone_chat_link` geht an die Nummer aus der Payload, nicht an einen Kunden:
Der Anrufer hat die SMS im Gespräch ausdrücklich gewünscht. Der Dispatcher
behandelt solche Ereignisse (`DIRECT_EVENTS`) gesondert, prüft aber trotzdem,
ob die Nummer zu einem Kunden gehört, der SMS abbestellt hat. Weiterhin gilt:
kein Versand am Outbox vorbei.

## 37. Anzahlungen über einen Zahlungsadapter, Demo mit Testzahlung

Stripe Checkout per REST (kein SDK) hinter `lib/payments`; echte Zahlungen nur
bei `settings.deposits.mode = live` **und** `STRIPE_SECRET_KEY`, sonst eine
Testzahlungsseite in WerkPlan (`/d/[token]/testzahlung`), die nichts abbucht.
Die Demo-Werkstatt wird beim Reset auf `mock` gesetzt. Bezahlt gilt eine
Anzahlung erst durch den signierten Webhook (`checkout.session.completed`),
nicht durch die Rückkehr-URL. Der Zahlungslink ist ein signiertes Token
(Entscheidung 23, Art `deposit`) und geht als `deposit_request` durch die
Outbox.

## 38. Anzahlung nur bei Online-Buchungen, unbezahlt kein Auto-Storno

Anzahlungen entstehen bei Buchungen über Website, KI-Chat und Telefon, wenn
eine Leistung `services.deposit_cents` hat oder der Kunde mindestens
`noShowThreshold` Mal nicht erschienen ist (Pauschale, der höhere Betrag
gilt). Termine, die der Meister selbst anlegt, bekommen keine. Eine
unbezahlte Anzahlung storniert den Termin nicht automatisch – das Risiko,
einen zahlungswilligen Kunden zu verlieren, ist größer als der Nutzen; der
Auftrag zeigt „Anzahlung offen“.

## 39. Storno- und Nichterscheinen-Regeln in der Datenbank

Ob eine Anzahlung erstattet, einbehalten oder hinfällig wird, entscheidet ein
Trigger auf `jobs` – gleich, ob über Kundenlink, Dashboard oder Mobile-App
storniert wird: rechtzeitig (≥ `freeCancellationHours`) → `refund_pending`,
später oder „Nicht erschienen“ → `forfeited`, unbezahlt → `cancelled`. Die
Erstattung selbst führt WerkPlan über den Adapter aus (pg_cron alle 10
Minuten, nur wenn etwas fällig ist). „Nicht erschienen“ setzt
`jobs.no_show_at` + Status `storniert` und zählt `customers.no_show_count`
per Trigger hoch (Zurücknehmen zählt herunter); nur Owner/Meister dürfen das.

## 40. Analyse zur Laufzeit aus den Aufträgen, eine reine Rechenfunktion

`lib/analytics/compute.ts` rechnet aus Zeilen (Aufträge, Schichten,
Arbeitsplätze, Öffnungszeiten, Befunde) alle Kennzahlen: Auslastung je
Wochentag/Stunde gegen die Schichtzeit der Mechaniker, je Mechaniker und je
Arbeitsplatz (gegen die Öffnungszeit), Umsatz je Kategorie (Untergrenze aus
`job_services.price_min_cents` abgeschlossener Aufträge, wie Entscheidung 25),
Nichterscheinen (bezogen auf fällige Termine), Buchungsquellen und
Freigabequote (grüne Befunde zählen nicht). Kein Materialized View und keine
Vorberechnung – bei Werkstattgrößen reicht eine Abfrage je Seitenaufruf.
Abwesenheiten mindern die Kapazität nicht (Vereinfachung).
Diagramme sind serverseitig gerendertes HTML ohne Chart-Bibliothek, einfarbig
(Primärfarbe), mit Tabellenansicht und Hover-Titeln.

## 41. KI-Wochenbericht nur aus Aggregaten

Das Modell bekommt ausschließlich Prozentwerte, Summen und Anzahlen;
Mechaniker heißen „Mechaniker 1…n“, keine Kunden-, Fahrzeug- oder
Mitarbeiternamen. Es liefert über ein Werkzeug 3–5 Empfehlungen (Titel,
Begründung, Kennzahl); weniger als drei gelten als fehlgeschlagen. Bericht und
die übergebenen Aggregate werden gespeichert (`ai_digests`), damit jede
Empfehlung nachvollziehbar bleibt. Versand montags per pg_cron als
`weekly_digest` an `workshops.email` durch die Outbox (Direktnachricht,
Entscheidung 36). Ohne Modellzugang werden nur die Kennzahlen gespeichert.

## 42. CalendarConnector: Abo, E-Mail, DMS-Stubs – Push über die Outbox

`lib/connectors` definiert `CalendarConnector` (`push(booking)`) mit
`EmailExportConnector` und `DmsStubConnector` (PV:Manager, Wessels+Müller);
das iCal-Abo ist der Pull-Weg. Ein Trigger auf `jobs` reiht bei neuer,
verschobener oder stornierter Buchung ein `calendar_export` in die Outbox ein
– nur, wenn die Werkstatt E-Mail-Export oder ein DMS eingestellt hat. Der
Dispatcher führt alle Push-Connectoren aus und protokolliert jedes Ergebnis
in `connector_deliveries`; die E-Mail geht über denselben Kanaladapter (mock
in der Demo) mit `.ics`-Anhang (gleiche UID, steigende SEQUENCE,
METHOD:CANCEL bei Storno). DMS-Stubs melden „noch nicht angebunden“ statt
still zu verwerfen, bis die Herstellerschnittstellen vorliegen.

Das iCal-Abo ist ein signiertes Token (Art `ical`, 5 Jahre) über eine
zufällige Feed-ID in den Einstellungen; „Neuen Link erzeugen“ ersetzt die ID
und entwertet alle alten Abos. Der Feed enthält Kundendaten (Name, Telefon),
weil er für das interne System der Werkstatt gedacht ist – darauf weist die
Seite hin.

## 43. „Nur Website“: gleiche Plattform, kein Dashboard, eigene Anbindungsseite

Werkstätten im Tarif `site_only` buchen über dieselbe API, Slot-Engine,
KI-Assistenten und Outbox wie alle anderen (Mechaniker, Arbeitsplätze und
Öffnungszeiten werden einmalig eingerichtet). Das WerkPlan-Dashboard bleibt
gesperrt; erreichbar ist nur `/anbindung` (eigene Route-Gruppe ohne
Dashboard-Layout) mit Abo-Link, E-Mail-Export, DMS-Auswahl und
Übertragungsprotokoll. Demo: zweite Werkstatt „Kfz-Service Ostend“
(`ostend.demo@example.com`), beim nächtlichen Reset neu aufgebaut; ihr
Website-Schlüssel bleibt erhalten.
