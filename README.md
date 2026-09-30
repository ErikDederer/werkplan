# WerkPlan

Werkstattverwaltung mit Kalender, Auslastung, Aufträgen und einer Anfragen-Inbox für die öffentliche Buchungsseite. Der Mitarbeiterbereich erfordert Supabase Auth und eine serverseitige Freigabe; das Projekt ist keine offene, gemeinsam veränderbare Demo mehr.

## Einrichtung

1. `npm ci` ausführen und `.env.example` nach `.env.local` kopieren.
2. `SUPABASE_DB_URL` für Drizzle und `SUPABASE_DB_URL_MIGRATE` für Wartungsarbeiten setzen.
3. Für die Anmeldung `SUPABASE_AUTH_URL` und `SUPABASE_AUTH_PUBLISHABLE_KEY` aus demselben Supabase-Projekt setzen. Hier einen Publishable-/Anon-Schlüssel verwenden, niemals den Service-Role-Schlüssel.
4. Mitarbeiter in Supabase Auth anlegen und ihre UUIDs in `WERKPLAN_STAFF_USER_IDS` eintragen (kommagetrennt). Eine erfolgreiche Anmeldung allein erteilt noch keinen Zugriff; nur freigegebene IDs sind berechtigt. Eine leere Liste sperrt den Bereich vollständig.
5. Für eine neue Datenbank `npm run db:migrate` ausführen. Bei der bestehenden, ursprünglich per SQL/MCP migrierten Datenbank zunächst die Migrationshistorie prüfen: dort nicht blind alle alten Drizzle-Migrationen erneut ausführen. Die neue Zugriffsmigration ist `drizzle/0004_server_only_access.sql`.
6. `npm run dev` starten und `/login` öffnen.

Sitzungen verwenden ein HttpOnly-Cookie (Secure in Produktion) und gelten höchstens eine Stunde, begrenzt durch die Token-Laufzeit. Danach ist eine erneute Anmeldung erforderlich. Ein Refresh-Token wird nicht gespeichert. Öffentliche Registrierung ist nicht Bestandteil dieser Anwendung; zusätzlich sollte sie in Supabase Auth deaktiviert sein.

## Datenzugriff

Die Buchungsseite schreibt weiterhin serverseitig mit dem Service-Role-Schlüssel in `booking_requests`. WerkPlan liest und bearbeitet Daten ausschließlich über Drizzle nach Prüfung des Mitarbeiters. Alle Repository-Abfragen verwenden `getStaffDb()`; eine Layout-Prüfung allein wäre für Server Actions nicht ausreichend.

Direkte Browser-/API-Zugriffe mit den Rollen `anon` und `authenticated` sind auf `booking_requests`, `jobs`, `job_parts` und `mechanics` gesperrt. Die Inbox aktualisiert sich bei sichtbarer Seite alle 15 Sekunden über den geschützten Server. Die alte öffentliche Realtime-Verbindung ist entfernt.

## Prüfung

```bash
npm run lint
npx tsc --noEmit
node --import tsx --test tests/auth.test.ts
npm run build
```

## Demo-Reset

Web-Reset und nächtlicher Cron sind deaktiviert: die alte Reset-Funktion würde auch eingegangene Buchungsanfragen löschen. `npm run db:seed` ist weiterhin ein bewusst auszuführendes, destruktives Entwicklungswerkzeug und darf nur gegen eine isolierte Testdatenbank laufen.

Weitere Details und die Reihenfolge der Umstellung stehen in [ARCHITECTURE.md](ARCHITECTURE.md).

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
