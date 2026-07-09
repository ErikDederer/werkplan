# WerkPlan

Werkstattverwaltung für Kfz-Betriebe — Kalender, Auslastung, Aufträge und
eine live Anfragen-Inbox für die öffentliche Buchungsseite. Demo-Projekt,
siehe [ARCHITECTURE.md](ARCHITECTURE.md) für die Datenschicht und den
gemeinsamen Vertrag mit der Buchungsseite.

## Setup

1. **Supabase-Projekt** anlegen (oder das gemeinsame Projekt mit der
   Buchungsseite `autowerkstatt-online-buchung` verwenden, falls es
   bereits existiert).
2. `.env.example` nach `.env.local` kopieren und ausfüllen:
   - `SUPABASE_DB_URL` — Connection String (Transaction Pooler, Port 6543)
   - `SUPABASE_DB_URL_MIGRATE` — Connection String (Direct, Port 5432),
     für Migrationen/Seed
   - `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` — für
     die Realtime-Inbox im Browser
   - `DEMO_RESET_SECRET` — beliebiger Zufallsstring, schützt
     `/api/demo/reset`
3. Migration ausführen:
   ```bash
   npm run db:migrate
   ```
4. Demo-Daten einspielen:
   ```bash
   npm run db:seed
   ```
5. Entwicklungsserver starten:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run db:generate` — neue Migration aus `lib/db/schema.ts` erzeugen
- `npm run db:migrate` — Migrationen gegen `SUPABASE_DB_URL_MIGRATE`
  ausführen
- `npm run db:seed` — alle Tabellen leeren und Demo-Daten (4 Mechaniker,
  ~35 Aufträge über die aktuelle Woche ±1 Woche, Ersatzteile, 3
  Online-Anfragen) neu einspielen, mit Daten relativ zu "heute"

## Struktur

- `/kalender` — Wochenkalender, Drag & Drop zum Umplanen
- `/auslastung` — Mechaniker-Auslastung, nicht zugewiesene Aufträge
- `/auftraege` — Tabelle aller Aufträge mit Suche/Filtern
- Auftrags-Detail als Drawer (Status, Ersatzteile, Zuweisung, Notizen)
- "Neue Anfragen"-Inbox — live über Supabase Realtime, siehe
  [ARCHITECTURE.md](ARCHITECTURE.md#realtime-inbox)

## Verbindung zur Buchungsseite

`booking_requests` wird von der öffentlichen Buchungsseite
(`autowerkstatt-online-buchung`, `/termin`) befüllt und von WerkPlan
gelesen/verwaltet. Details und der Schema-Vertrag stehen in
[ARCHITECTURE.md](ARCHITECTURE.md#shared-contract-booking_requests).

## Demo-Reset

Die Demo ist öffentlich und wird von Besuchern verändert. Sie wird
täglich um 04:00 Uhr per Vercel Cron zurückgesetzt (`vercel.json` →
`POST /api/demo/reset`), zusätzlich gibt es einen "Demo zurücksetzen"-
Button im Footer. Siehe [ARCHITECTURE.md](ARCHITECTURE.md#demo-reset).

Kein Login: Die Demo ist bewusst offen. Eine Produktivversion würde
Supabase Auth + Row Level Security pro Werkstatt ergänzen, siehe
[ARCHITECTURE.md](ARCHITECTURE.md#no-auth).
