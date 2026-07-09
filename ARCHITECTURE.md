# Architecture

## Data layer

WerkPlan uses a real Postgres database (Supabase) via [Drizzle
ORM](https://orm.drizzle.team), not an in-memory store — this is a
persistent public demo that visitors mutate (drag jobs around, accept
bookings, etc.), reset nightly rather than per-request.

- **Schema**: [lib/db/schema.ts](lib/db/schema.ts) — `mechanics`, `jobs`,
  `job_parts`, `booking_requests`.
- **Client**: [lib/db/client.ts](lib/db/client.ts) — lazily-initialized
  Drizzle client over `postgres-js`, throws a clear error if
  `SUPABASE_DB_URL` is missing rather than crashing at import time (so
  pages that don't touch the DB still build/render).
- **Migrations**: [drizzle/](drizzle/), generated with
  `npm run db:generate` and applied with `npm run db:migrate`. The
  initial migration is hand-edited after generation to add indexes, RLS,
  and the Realtime publication — see the file's comments.
  `0001_enable_rls_internal_tables.sql` enables bare RLS (no policies) on
  `mechanics`/`jobs`/`job_parts` so the public anon key — embedded in the
  browser for the Realtime inbox subscription — can't read or write them
  via the REST API; the app never needs that access since it only talks
  to these tables through Drizzle's direct Postgres connection, which
  bypasses RLS. Both migrations were applied to the current deployment via
  the Supabase MCP tool rather than `drizzle-kit migrate`, so
  drizzle-kit's own migration-tracking table was never populated for
  this project. Running `npm run db:migrate` against that same project
  later would try to re-run `0000`'s non-idempotent `CREATE TABLE`
  statements and fail — apply any future migrations via MCP/SQL editor
  too, or reconcile drizzle-kit's tracking table first.
- **Repositories**: [lib/repositories/](lib/repositories/) is the only
  thing UI code may import for data access. Route handlers, server
  actions and server components call these functions; nothing outside
  `lib/repositories/` and `lib/db/` imports Drizzle or `pg` directly.
  Swapping Postgres/Drizzle for something else later means rewriting
  these files, not the UI.

## Shared contract: booking_requests

The public booking site ([autowerkstatt-online-buchung](../autowerkstatt-online-buchung))
and WerkPlan share one Supabase project and one `booking_requests` table.
The site writes rows (via a service-role key, server-side only); WerkPlan
reads, accepts (→ creates a `job`), or declines them.

- The site's `supabase/migrations/0001_booking_requests.sql` and
  WerkPlan's `drizzle/0000_*.sql` both define this table with
  `CREATE TABLE IF NOT EXISTS`, so either migration can run first
  against the shared project without conflicting.
- `service_type` values are a fixed slug list shared with the site's
  `lib/site-config.ts` services — see [lib/domain/services.ts](lib/domain/services.ts),
  which is WerkPlan's single source of truth for those slugs, labels,
  and default durations.
- If this schema changes, update the migration in **both** repos.

## Realtime inbox

The "Neue Anfragen" inbox subscribes to Postgres changes on
`booking_requests` using `@supabase/supabase-js` **in the browser**,
via `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` — a
separate path from the Drizzle/`SUPABASE_DB_URL` connection used for
everything else. This requires:

1. The table added to the `supabase_realtime` publication (done in the
   migration).
2. An RLS policy granting the `anon` role `SELECT` on `booking_requests`
   (also in the migration) — Realtime respects RLS for the anon key.
   This is intentionally open because the demo has no auth; a
   production version would scope it to authenticated workshop staff
   and likely broadcast via a server-side channel instead of a public
   SELECT policy.
3. `NEXT_PUBLIC_SUPABASE_ANON_KEY` must be the **legacy JWT anon key**,
   not the newer `sb_publishable_...` key. Verified against a live
   project: with the publishable key, `channel.subscribe()` reports
   `SUBSCRIBED` and nothing errors, but no `postgres_changes` events
   ever arrive — a silent failure, not a crash. Swapping in the legacy
   anon key (same Supabase project, Project Settings -> API) fixed it
   immediately. See `.env.example`'s comment on this variable.

## No auth

There is no login. Every visitor sees and can mutate the same shared
demo data. A production version would add Supabase Auth (one workshop
= one account) and Row Level Security policies scoping every table to
`auth.uid()`'s workshop, replacing the open anon-select policy above
with per-workshop policies.

## Demo reset

Because the data is public and mutable, it's reset nightly:

1. `POST /api/demo/reset` re-runs the seed logic (wipes and reinserts
   mechanics, jobs, job_parts, and 3 fresh booking_requests with dates
   relative to "now"). Requires the `x-demo-reset-secret` header to
   match `DEMO_RESET_SECRET`.
2. A Vercel Cron job (`vercel.json`) calls that endpoint nightly at
   04:00 workshop time.
3. A "Demo zurücksetzen" button in the footer calls the same endpoint
   via a server action, for anyone who wants a clean slate immediately
   (e.g. before a live demo).

## Future: real multi-tenant version

Not needed for this demo, but noted for anyone extending it:

- Add a `workshops` table; every other table gets a `workshop_id` FK.
- Supabase Auth + RLS scoping all reads/writes to the authenticated
  user's workshop.
- Replace the open anon-select Realtime policy with one scoped to
  `workshop_id = (select workshop_id from staff where user_id = auth.uid())`.
- The booking site would need to know which workshop it's booking into
  (subdomain, or a `workshop_id` in its own config) instead of writing
  to one global table.
