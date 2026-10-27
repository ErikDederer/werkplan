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

Zugriff auf das Dashboard erhält, wer in `workshop_members` als `owner` oder
`meister` eingetragen ist. Keine öffentliche Registrierung. Geheimnisse liegen
nur in Server-Umgebungsvariablen; kein Schlüssel hat ein `NEXT_PUBLIC_`-Präfix.

## Skripte

- `npm run dev` / `npm run build` / `npm run lint`
- `npm test` — Unit-Tests (Slot-Engine inkl. Sommerzeit, Anforderungen,
  Auth-Policy, Formatierung, Feature-Flags)
- `npm run test:int` — Integrationstest gegen die Demo-Datenbank: vier
  parallele Buchungen desselben Slots → genau eine gewinnt (räumt auf)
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

## Struktur

- `app/(dashboard)/` — Kalender, Auslastung, Aufträge, Anfragen, Kunden,
  Leistungen, Ressourcen
- `app/api/public/v1/` — Buchungs-API für die Website
- `lib/scheduling/` — Slot-Engine, Kontext-Loader, Buchungsservice, Zeitzonen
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
