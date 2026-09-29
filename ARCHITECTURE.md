# Architecture

## Authorization boundary

`lib/auth/session.ts` reads an HttpOnly access-token cookie and asks Supabase Auth to verify it with `getUser(token)`. Only non-anonymous users whose UUID is in the server-side `WERKPLAN_STAFF_USER_IDS` allowlist are accepted. No credentials or tokens are returned to client components. Missing configuration, missing/invalid/expired tokens, non-staff users and Auth outages fail closed.

`lib/db/staff-client.ts` authorizes before obtaining the privileged Drizzle connection. Every query in `lib/repositories/` uses that boundary, covering both server rendering and directly invoked Server Actions. The dashboard layout checks separately for a predictable login redirect. There is no multi-tenant model: every approved staff member has access to this one workshop.

Tokens are not refreshed. Login caps the cookie at one hour or the access-token expiration, whichever comes first. Logout removes the local cookie. A copied bearer token can remain valid until its Supabase expiration; remove the user from the allowlist for immediate application-level exclusion after the configuration change is deployed.

## Database access

The shared Supabase database has four protected tables: `booking_requests`, `jobs`, `job_parts`, `mechanics`. Migration `0004_server_only_access.sql` revokes all table privileges from PUBLIC, anon and authenticated and installs restrictive deny policies. These policies override older permissive mobile-demo policies. The booking site's server-side service_role insert and WerkPlan's privileged direct Postgres connection remain supported.

RLS does not protect the privileged Drizzle connection from an unguarded server function. Keep runtime queries behind `getStaffDb()`; do not import the raw client into UI code or public actions.

The public booking site and WerkPlan share service IDs and booking columns. The companion booking-site migration applies the same idempotent lockdown to any of the four tables that exist. Existing data is not deleted or modified.

## Inbox and resets

`InboxProvider` refreshes server-rendered data every 15 seconds while visible and on window focus. No browser Supabase client or public Realtime subscription remains. Session expiration therefore blocks the next refresh as well as all subsequent mutations.

Both HTTP methods on `/api/demo/reset` return 410, the reset action does nothing, and no cron is configured. The seed CLI is for isolated development databases only and is not called by runtime routes.

## Deployment sequence

1. Apply the idempotent shared-table lockdown to close direct API access. This disables the old unauthenticated mobile demo and browser Realtime; those clients must not be given new public table grants.
2. Configure Auth and the staff allowlist, then deploy this guarded application. Until that deployment succeeds, the old public dashboard still exposes data through its privileged server connection even though direct API access is closed. Deploying with an empty allowlist safely blocks all dashboard access until staff setup is complete.
3. Verify logged-out page and action requests are denied, allowed staff can manage the inbox, and a booking-site submission still succeeds. Keep public registration disabled and use provider login rate limits.
4. Remove or protect old deployment URLs containing the previous public dashboard; replacing the production alias alone may leave historical previews reachable.

The existing project originally applied migrations through SQL/MCP, not Drizzle's journal. Reconcile tracking before running all historical Drizzle migrations. Do not restore an old migration that grants public SELECT on booking data.
