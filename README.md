# WerkPlan

Werkstattverwaltung für Kfz-Betriebe und Backend der Plattform: Kalender,
Auslastung, Aufträge, Anfragen-Inbox, Leistungskatalog, Ressourcen und
Kundenstamm — plus die öffentliche Buchungs-API für die Werkstatt-Website
(`../autowerkstatt-online-buchung`) und die Datenbasis der Mechaniker-App
(`../werkplan-mobile`). Architektur: [ARCHITECTURE.md](ARCHITECTURE.md),
Entscheidungen: [docs/decisions.md](docs/decisions.md).

**Öffentliche Demo:** Alle drei Projekte teilen eine Demo-Datenbank, die jede
Nacht um 02:00 UTC zurückgesetzt wird. Der Demo-Zugang `demo@example.com` ist
Inhaber der Demo-Werkstatt „Autowerkstatt Nord“.

Demo-Zugänge für Web und Mobile-App (Passwort jeweils `demo1234`; sie sehen nur
die Demo-Werkstatt):

| Rolle | E-Mail |
| --- | --- |
| Meister (Web + App) | `meister.demo@example.com` |
| Mechaniker (App) | `markus.fischer.demo@example.com` |
| Mechaniker (App) | `sabine.krueger.demo@example.com` |
| Mechaniker (App) | `jonas.wittmann.demo@example.com` |
| Mechaniker (App) | `deniz.aydin.demo@example.com` |
| Mechaniker (App) | `tim.brandes.demo@example.com` |
| Inhaber „Kfz-Service Ostend“ (Tarif *Nur Website*, nur `/anbindung`) | `ostend.demo@example.com` |

## Einrichtung

1. `npm ci`, dann `.env.example` nach `.env.local` kopieren und ausfüllen
   (Tabelle unten).
2. Schema anwenden: `npm run db:push` (Supabase CLI, Dateien aus
   `supabase/migrations`). `npm run db:push -- --dry-run` zeigt vorher, was
   angewendet würde.
3. Demo-Daten: `npm run db:seed` (läuft auch nächtlich per pg_cron).
4. Optional Demo-Logins für Meister und Mechaniker (Mobile-App):
   `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/create-demo-users.mjs`.
   Der Service-Role-Schlüssel wird nur für diesen Aufruf gebraucht und nirgends gespeichert.
5. Website-Schlüssel ausstellen: `npx tsx scripts/rotate-site-key.ts autowerkstatt-nord`
   und den ausgegebenen Wert als `WERKPLAN_API_KEY` bei der Website eintragen.
6. `npm run dev` (Port 3000) und `/login` öffnen.

### Umgebungsvariablen

| Variable | Wofür | Hinweis |
| --- | --- | --- |
| `SUPABASE_DB_URL` | Drizzle-Laufzeitverbindung | Transaction Pooler, Port 6543 |
| `SUPABASE_DB_URL_MIGRATE` | `db:push`, `db:seed`, Skripte | Direktverbindung, Port 5432 |
| `SUPABASE_AUTH_URL` | Mitarbeiter-Login | `https://<ref>.supabase.co` |
| `SUPABASE_AUTH_PUBLISHABLE_KEY` | Mitarbeiter-Login | Publishable/Anon-Key, nie Service-Role |
| `ANTHROPIC_API_KEY` | KI-Assistent | ohne Schlüssel antwortet ein ehrliches Offline-Modell |
| `ANTHROPIC_MODEL` | KI-Assistent | Standard `claude-sonnet-5-5` |
| `AI_EFFORT` | KI-Assistent | `low` \| `medium` \| `high`, Standard `medium` |
| `AI_DAILY_MESSAGE_LIMIT` | Kostenbremse | Nachrichten pro Werkstatt und Tag, Standard 1500 |
| `APP_URL` | Kundenlinks | öffentliche WerkPlan-URL, z. B. `https://werkplan.vercel.app` |
| `LINK_SIGNING_SECRET` | Kundenlinks | Pflicht in Produktion; Wechsel entwertet alle Links |
| `CRON_SECRET` | `/api/internal/*` | gleicher Wert in Supabase Vault (`scripts/set-cron-secrets.ts`) |
| `RESEND_API_KEY`, `EMAIL_FROM` | E-Mail-Versand | leer → simuliert |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` / `TWILIO_FROM` | SMS-Versand | leer → simuliert |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` | WhatsApp-Versand | leer → simuliert; Vorlage bei Meta freigeben |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Fotos, Sprachnotizen, Dokumentscans (Storage) | **nur Server**; ohne sie keine Uploads (Phase 4/5) |
| `STT_API_KEY`, `STT_API_URL`, `STT_MODEL` | Spracherkennung der Sprachnotizen | OpenAI-kompatibel (`/audio/transcriptions`), Standard `https://api.openai.com/v1` + `whisper-1`; leer → markiertes Demo-Transkript |
| `TWILIO_AUTH_TOKEN` (+ Nummer in WerkPlan) | Telefonassistent (Twilio Voice) | Webhooks `/api/phone/v1/twilio/voice` und `/status`; leer → nur Simulator |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Anzahlungen | Webhook `/api/webhooks/stripe` (`checkout.session.completed`); leer oder Modus „Test“ → Testzahlungsseite |

### Ohne Schlüssel starten (Mock-Adapter)

Alles außer der Datenbank läuft ohne externe Schlüssel: Nachrichten landen als
„Simuliert“ im Postausgang, Sprachnotizen bekommen ein markiertes
Demo-Transkript, Anrufe laufen über den Text-Simulator (`/telefon/simulator`),
Anzahlungen über eine Testzahlungsseite, Kalender-Exporte als simulierte
E-Mail. Ohne `ANTHROPIC_API_KEY` antworten Chat, Telefon, Befundtexte,
Dokumentscan, Kostenvoranschlag und Wochenbericht ehrlich „KI nicht verbunden“
(Entscheidung 17) – die Abläufe bleiben bedienbar. Die Demo-Werkstatt ist
dauerhaft auf `mock` gestellt (Nachrichten, Zahlungen), egal welche Schlüssel
gesetzt sind.

Zugriff auf das Dashboard erhält, wer in `workshop_members` als `owner` oder
`meister` eingetragen ist. Keine öffentliche Registrierung. Geheimnisse liegen
nur in Server-Umgebungsvariablen; kein Schlüssel hat ein `NEXT_PUBLIC_`-Präfix.

## Skripte

- `npm run dev` / `npm run build` / `npm run lint`
- `npm test` — Unit-Tests (Slot-Engine inkl. Sommerzeit, Anforderungen,
  Auth-Policy, Formatierung, Feature-Flags, Fahrzeugschein-Felder,
  Kostenvoranschlag-Summen, Telefon-Sprachmatrix, Anzahlungsregeln,
  Stripe-Signatur, Analyse-Kennzahlen, iCal)
- `npm run test:int` — Integrationstests gegen die Demo-Datenbank (räumen auf):
  parallele Buchungen desselben Slots → genau eine gewinnt; KI-Chat bucht auf
  Türkisch; Nachrichtenfluss von der Buchung über Erinnerungslink
  (bestätigen/verschieben/absagen), Annahme und „Fertig“ bis zur Abmeldung;
  Kampagnenlauf ist idempotent
- `npm run eval:chat` — Sprach- und Grenz-Szenarien des KI-Assistenten gegen das
  echte Modell (de, tr, ru, uk, pl, ar, Sprachwechsel, Sicherheitsfall;
  braucht `ANTHROPIC_API_KEY`, schreibt nichts, kostet wenige Cent)
- `npm run db:push` — Migrationen anwenden
- `npm run db:seed` — Demo-Daten neu erzeugen (destruktiv für die Demo-Werkstatt)

## Demo in 5 Minuten (Phase 1: intelligente Planung)

1. **Website** (`localhost:3001/termin`): „Klimaservice“ wählen. Die ersten
   freien Tage liegen nach Jonas' Urlaub — nur er hat die Qualifikation
   Klimaservice. Uhrzeit wählen, Daten eingeben, „Termin verbindlich buchen“.
2. **WerkPlan Kalender**: der Termin steht sofort im Kalender, Mechaniker und
   Arbeitsplatz sind automatisch eingeplant, Quelle „Website“.
3. **Doppelbuchung zeigen**: dieselbe Uhrzeit in einem zweiten Browserfenster
   buchen → „Dieser Termin wurde gerade vergeben“ mit drei Alternativen.
4. **Neuer Auftrag** (Topbar): Leistung + Tag wählen → nur freie Zeiten,
   Mechaniker „automatisch“ oder einer der freien.
5. **Anfragen**: offene Anfragen von Website und Telefon. Ist der Wunschtermin
   frei, teilt „Annehmen“ Mechaniker und Arbeitsplatz automatisch zu; ist er
   belegt, erscheinen die nächsten freien Termine zum direkten Annehmen.
6. **Ressourcen**: Abwesenheit für einen Mechaniker eintragen → betroffene
   Termine werden online nicht mehr angeboten. Hebebühne außer Betrieb
   nehmen → weniger freie Slots.
7. **Kunden & Fahrzeuge**: Filter „HU fällig“ zeigt die Kandidaten für die
   HU-Erinnerung (Phase 3), inkl. Sprache und Einwilligungen.
8. **Mobile-App** (Expo Go): als Mechaniker anmelden → „Mein Tag“; Verschieben
   ist nur dem Meister erlaubt.

## Demo Phase 2: KI-Assistent (3 Minuten)

1. **Website** → Button „Termin per Chat“. Hinweis lesen: der Assistent sagt
   von sich aus, dass er eine KI ist, und zeigt die Datenschutzinfo.
2. Auf Türkisch schreiben: „Merhaba, klimam soğutmuyor, ne kadar tutar?“ →
   Antwort auf Türkisch mit Klimaservice, Dauer und Preisrahmen aus dem
   Katalog und dem Hinweis, dass der genaue Preis erst nach der Prüfung
   feststeht.
3. Freie Termine erscheinen als Buttons (in der Sprache des Kunden
   formatiert); einen antippen, Fahrzeug, Name und Telefon angeben,
   bestätigen → Buchungskarte „Termin gebucht“.
4. **WerkPlan Kalender**: Auftrag mit „KI“-Kennzeichen. Im Auftrag →
   „Vom KI-Assistenten gebucht“: deutsche Zusammenfassung, Sprache Türkisch,
   Originalverlauf.
5. Auf Arabisch nach einer Garantie fragen („هل تضمنون…“) → keine Garantie,
   Verweis auf die Diagnose; Verlauf rechts-nach-links.
6. „Ich möchte mit einem Menschen sprechen“ → Assistent fragt nach der
   Telefonnummer und übergibt; in WerkPlan unter **Anfragen →
   Rückrufwünsche aus dem KI-Chat** mit Grund, Zusammenfassung und
   „Erledigt“.

## Demo Phase 3: Kundennachrichten und Kampagnen (4 Minuten)

Alle Nachrichten der Demo-Werkstatt werden simuliert und erscheinen
vollständig im **Postausgang** – es wird niemand angeschrieben.

1. **Website**: einen Termin buchen (eigene E-Mail-Adresse angeben). In
   WerkPlan → **Nachrichten → Postausgang** steht nach wenigen Sekunden die
   Terminbestätigung mit vollem Text; die Erinnerung ist für 24 h vorher
   geplant (Filter „Geplant“).
2. Den Link „Termin bestätigen, verschieben oder absagen“ aus dem Text
   öffnen (ohne Login): **Bestätigen** → im Kalender erscheint am Auftrag ein
   grünes Kalendersymbol. **Verschieben** → freie Zeiten derselben Leistung;
   neue Zeit wählen → Auftrag zieht im Kalender um, „Termin verschoben“ geht
   raus, die alte Erinnerung wird verworfen.
3. **Mobile-App** als Mechaniker: im eigenen Auftrag „Fahrzeug angenommen“,
   dann Status „Fertig“ → im Postausgang „Fahrzeug angenommen“ und
   „Abholbereit“ per SMS (sofern der Kunde eingewilligt hat, sonst E-Mail).
   Nach „Abgeholt“ folgt 2 h später die Bitte um eine Google-Bewertung.
4. **Mehrsprachig**: Postausgang nach „Erinnerung“ filtern → Kunden mit
   Türkisch, Ukrainisch, Russisch … erhalten den Text automatisch übersetzt
   (nur die Vorlage geht an die KI, Kundendaten werden danach eingesetzt).
5. **Vorlagen**: z. B. „Abholbereit“ auf Deutsch anpassen, Platzhalter per
   Klick einfügen, Vorschau rechts; SMS-Länge wird mitgezählt.
6. **Kampagnen**: HU-Erinnerung, Herbst-Reifenwechsel und fällige
   Inspektion mit Zielgruppe („fällig“ vs. „mit Einwilligung erreichbar“),
   Erfolg der letzten 90 Tage (geklickt, gebucht, Umsatz ab …) und
   „Jetzt senden“ – zweimal senden schreibt niemanden doppelt an.
7. **Abmelden**: Link „Benachrichtigungen abbestellen“ aus einer Nachricht →
   ein Klick, Einwilligung mit Zeitstempel widerrufen; weitere SMS gehen an
   diesen Kunden nicht mehr raus.

## Demo für Käufer in 5 Minuten (alle Phasen)

Vorher: Demo-Zugang `meister.demo@example.com` / `demo1234` im Browser, auf dem
Handy Expo Go mit `markus.fischer.demo@example.com`. Website parallel offen.

1. **Online gebucht, mit Anzahlung (40 s).** Website → „Zahnriemenwechsel“ →
   Termin → beim Fahrzeug „Fahrzeugschein fotografieren“ (Musterbild:
   `public/demo-media/documents/fahrzeugschein-muster.jpg`) → Felder sind
   ausgefüllt → buchen. Bestätigungsseite: „Anzahlung jetzt bezahlen“ →
   Testzahlung. In WerkPlan steht der Termin im Kalender mit „Anzahlung 100 €
   · bezahlt“.
2. **Anruf (60 s).** WerkPlan → *Telefonassistent → Anruf simulieren* →
   „Anruf starten“ → Beispielsatz „Bremsen quietschen…“ → der Assistent stellt
   sich als KI vor, schlägt Zeiten vor, bucht, schickt SMS. Danach *Anrufe*:
   Transkript + deutsche Zusammenfassung. Kurmandschi-Beispiel zeigt den
   Fallback (SMS mit Chat-Link in der Sprache des Anrufers).
3. **Digitale Annahme (90 s).** Mobile: heutiger Auftrag → „Befund hinzufügen“
   → Foto, „Dringend“, einsprechen → WerkPlan → Auftrag → *Befunde &
   Freigaben*: KI-Text in Kundensprache, Preis aus dem Katalog → „Freigabe
   anfordern“ → Postausgang zeigt die SMS → Link öffnen → „Freigeben“ → im
   Auftrag steht die Entscheidung mit Zeitstempel.
4. **Kostenvoranschlag (30 s).** *Kostenvoranschläge* → Problem beschreiben →
   KI-Entwurf aus dem Katalog → PDF.
5. **Analyse (40 s).** *Analyse*: Heatmap (Donnerstag schwach), Mechaniker und
   Hebebühnen, Umsatz nach Kategorie, Nichterscheinen, Quellen, Freigabequote
   und der KI-Wochenbericht mit konkreten Empfehlungen („Donnerstag füllen…“).
6. **Nur Website (20 s).** Abmelden, `ostend.demo@example.com` → kein
   Dashboard, nur *Kalender-Anbindung*: iCal-Abo-Link, E-Mail-Export mit .ics,
   PV:Manager „noch nicht angebunden“ und das Übertragungsprotokoll.

## Phasen 4–9 im Überblick

| Phase | Wo | Feature-Flag (Tarif) |
| --- | --- | --- |
| 4 Digitale Annahme & Freigabe | Mobile „Befunde“, Auftrag → *Befunde & Freigaben*, Kundenseite `/f/…` | `digital_inspection` (Pro), `ai_inspection_text` (AI) |
| 5 Fahrzeugschein-Scan, Kostenvoranschlag | Kunden → Fahrzeug, Website-Buchung, *Kostenvoranschläge* | `document_scan`, `ai_estimates` (AI) |
| 6 Telefonassistent | *Telefonassistent* (Anrufe, Simulator, Einstellungen) | `ai_phone` (AI) |
| 7 Anzahlung, Storno, Nichterscheinen | *Storno & Anzahlung*, Auftrag, Kunden, Kundenseite `/d/…` | `deposits` (Pro) |
| 8 Analyse & KI-Wochenbericht | *Analyse*, Montags-E-Mail | `analytics` (Pro), `ai_digest` (AI) |
| 9 Kalender-Anbindung, Nur Website | `/anbindung`, iCal `/api/connectors/ical/…` | `calendar_connector` (Pro, Nur Website) |

Website-Schlüssel der zweiten Demo-Werkstatt (z. B. um die Website im Modus
„Nur Website“ zu zeigen): `npx tsx scripts/rotate-site-key.ts kfz-service-ostend`
und den Wert als `WERKPLAN_API_KEY` einer zweiten Website-Instanz setzen.

## Struktur

- `app/(dashboard)/` — Kalender, Auslastung, Aufträge, Anfragen, Kunden,
  Leistungen, Ressourcen
- `app/api/public/v1/` — Buchungs-API für die Website (inkl. `document-scans`)
- `app/api/mobile/v1/` — Mobile-API (Befunde, Sprachnotizen, Anfragen annehmen; Supabase-JWT)
- `app/api/phone/v1/` — Telefon: Twilio-Webhooks und Mock-Anbieter des Simulators
- `app/(customer)/` — Kundenseiten ohne Login: Termin (`/t`), Freigabe (`/f`), Anzahlung (`/d`)
- `app/(portal)/anbindung` — Kalender-Anbindung (auch im Tarif „Nur Website“)
- `lib/inspection/`, `lib/documents/`, `lib/estimates/`, `lib/phone/`, `lib/payments/`,
  `lib/deposits/`, `lib/analytics/`, `lib/connectors/` — Phasen 4–9
- `lib/storage/` — privater Supabase Storage (Medien, Dokumente)
- `lib/scheduling/` — Slot-Engine, Kontext-Loader, Buchungsservice, Zeitzonen
- `lib/ai/` — KI-Assistent: Modellzugang, Werkzeuge, Prompt, Gesprächsablauf,
  Audit, Spracherkennung (siehe [docs/languages.md](docs/languages.md))
- `lib/repositories/` — einzige Datenzugriffsschicht der UI (Workshop-Scope)
- `lib/public-api/` — Schlüsselprüfung, Rate-Limit, öffentliche Werkstattinfo
- `supabase/migrations/` — Schema, RLS, Seed-Funktion, Cron-Jobs

### Password recovery in production

Set Supabase Authentication → URL Configuration → Site URL to
`https://werkplan.vercel.app/reset-password`. This is the default landing page
for recovery emails sent from the Supabase dashboard. The app's
`/forgot-password` form explicitly uses the same URL. Do not leave the default
`localhost:3000` URL in the hosted project. This shared project currently uses
Auth for WerkPlan staff; review the default landing page before adding other
Auth clients.

Recovery links initialize an in-memory Supabase session on `/reset-password`;
tokens are removed from the address bar and are not persisted in browser storage.
After the user saves a new password, the temporary session is signed out and the
user signs in normally at `/login`. Recovery never creates a WerkPlan staff
cookie or changes the staff allowlist. Invalid, expired, already-used links and
reloads after token removal require a fresh email. Previously sent localhost
links should be discarded and a new email requested after updating the Site URL.
Only the publishable key is passed to the recovery client; no privileged key is
used. Supabase email rate limits apply.
