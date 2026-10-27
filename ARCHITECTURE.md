# Architecture

WerkPlan is the backend and admin UI of a three-part product for German car
workshops: the public workshop website (`../autowerkstatt-online-buchung`),
this dashboard, and the mechanics' app (`../werkplan-mobile`). All three use
one Supabase Postgres project (eu-central-1). Decisions and their reasoning:
[docs/decisions.md](docs/decisions.md).

```
Website (Next.js) ──Bearer site key──▶ WerkPlan /api/public/v1 ─┐
                                                                ├─▶ Postgres (Supabase)
WerkPlan UI (Server Components/Actions) ─▶ repositories ────────┤   RLS + exclusion constraints
                                                                │
WerkPlan Mobile (Expo) ──Supabase Auth JWT── RLS ───────────────┘
```

## Data model

Source of truth: [supabase/migrations](supabase/migrations), mirrored for
typed queries in [lib/db/schema.ts](lib/db/schema.ts).

- **Tenancy:** `workshops` (plan, booking mode, slot step, lead time,
  horizon, hashed site key, settings JSON with FAQ/cancellation policy),
  `workshop_members` (auth user → workshop, role, optional mechanic),
  `workshop_features` (per-workshop overrides of plan features).
- **Calendar:** `workshop_hours` (windows per ISO weekday, lunch = two
  windows), `workshop_closures`.
- **Resources:** `mechanics` (skills), `mechanic_shifts`,
  `mechanic_absences`, `bays` (lift, tyre fitting, alignment, work station).
- **Catalog:** `services` (DE/EN, category, duration, buffer, price range,
  required bay type and skill, online bookable).
- **Customers:** `customers` (preferred language, no-show count),
  `vehicles` (plate, VIN, HSN/TSN, first registration, next HU, mileage),
  `communication_consents`.
- **Work:** `jobs` (starts_at/ends_at/blocked_until + generated time_range,
  mechanic, bay, customer/vehicle links, source, created_by_ai),
  `job_services`, `job_parts`, `booking_requests` (channel record: website,
  phone, AI chat), `ai_audit_log`.

Exclusion constraints on `jobs` reject overlapping time ranges per mechanic
and per bay. `date`/`slot` are trigger-maintained workshop-local mirrors of
`starts_at`; writing `date`/`slot` alone moves a job.

## Access

- **Dashboard:** `lib/auth/session.ts` verifies the HttpOnly access-token
  cookie with Supabase Auth, then loads the membership. Only `owner` and
  `meister` get in; failures fail closed. `lib/db/staff-client.ts`
  `getStaffScope()` returns the privileged Drizzle client plus the member's
  `workshopId`; every repository filters by it (the connection bypasses
  RLS, so this is the isolation boundary). Server Actions call
  `requireStaff()` before validation.
- **Mobile:** signs in with Supabase Auth and queries as `authenticated`;
  RLS limits rows to the member's workshop, mechanics may only update their
  own jobs, and a trigger blocks them from moving or reassigning jobs.
- **Website:** no database credentials. It calls the public API with its
  workshop's site key (`lib/public-api/auth.ts`), which identifies the
  tenant and is checked against the plan's features.
- **anon:** denied on every table.

## Scheduling

- [lib/scheduling/engine.ts](lib/scheduling/engine.ts): pure function,
  free starts for a set of requirements given a loaded context.
- [lib/scheduling/context.ts](lib/scheduling/context.ts): loads that
  context for a workshop and date range (explicit db + workshopId, so the
  public API and future AI tools share it).
- [lib/scheduling/booking.ts](lib/scheduling/booking.ts):
  `bookAppointment()` re-validates, upserts customer/vehicle, records
  consents and inserts the job, retrying the next mechanic/bay option in a
  savepoint if a concurrent booking won the constraint.
- Used by: new-job dialog (free times, auto or explicit mechanic), inbox
  (is the wish still free? alternatives; accept auto-assigns), workload
  (one-click assign suggestion), public API.

## Public API (`app/api/public/v1`)

| Route | Purpose |
| --- | --- |
| `GET /workshop` | contact, opening hours, upcoming closures, bookable catalog, FAQ, booking rules |
| `GET /slots?services=…&from=…&to=…` | free start times only |
| `POST /bookings` | instant booking or request; `409` with three alternatives if taken |

Rate limits are shared across instances via `private.rate_limit_hit` in
Postgres (workshop + end-user IP).

## AI booking assistant (`lib/ai/`)

```
Widget (site) ─▶ /api/chat (site proxy, adds site key + visitor IP)
              ─▶ POST /api/public/v1/chat ─▶ handleChatMessage()
                   rate limits · token-bound conversation · history from ai_messages
                   runTurn(): Claude ⇄ tools (≤ 6 rounds) ─▶ slot engine / bookAppointment
                   append new messages · update ai_conversations
```

- `model.ts` — `ChatModel` seam: Claude via `@anthropic-ai/sdk` (beta
  messages, prompt caching, server-side refusal fallback), `OfflineModel`
  without credentials. EU-hosted providers would be further implementations.
- `tool-definitions.ts` — strict JSON schemas for `search_services`,
  `get_workshop_info`, `get_free_slots`, `create_booking`, `handoff_to_human`;
  stable order so tools + system prompt form a cached prefix.
- `tools.ts` — zod re-validation, execution against the real services,
  audit entries (`ai_audit_log`, PII masked by `redact.ts`), UI hints for the
  widget (slot chips, booking card, handoff).
- `runner.ts` — one customer message → reply; append-only history replayed
  unchanged (thinking/tool blocks), bounded loops, refusal/max_tokens handling.
- `prompts.ts` — AI disclosure, reply language, German internal fields,
  catalog-only prices, no diagnoses, safety handoff, injection rules.
- `language.ts` — script/word heuristics for direction and a first guess;
  the model's `customer_language` is authoritative (see docs/languages.md).

WerkPlan shows the result in the job drawer ("Vom KI-Assistenten gebucht":
German summary, language, original transcript) and in Anfragen
("Rückrufwünsche aus dem KI-Chat"). Conversations are deleted after 90 days,
the demo workshop's nightly.

## Demo data and reset

`demo_admin.reset_werkplan_demo()` seeds "Autowerkstatt Nord" (18 services,
5 mechanics with shifts and absences, 6 bays, 24 customers with 30
vehicles, ~140 jobs around today, 3 open requests) deterministically and
within the scheduling rules. `npm run db:seed` and the nightly pg_cron job
(02:00 UTC) call the same function. Mechanic ids are fixed so mobile logins
survive resets. The pre-demo data is preserved in schema `archive_20261026`
(not exposed) and git tag `pre-demo-2026-10-26`.
