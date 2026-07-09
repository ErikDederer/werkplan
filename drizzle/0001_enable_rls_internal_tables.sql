-- jobs, mechanics, and job_parts are only ever read/written through
-- Drizzle's direct Postgres connection (which bypasses RLS), never through
-- the anon-key REST API. But NEXT_PUBLIC_SUPABASE_ANON_KEY is embedded in
-- the browser bundle for the Realtime inbox subscription, making that key
-- effectively public — so bare RLS (no policies) closes off public REST
-- read/write access to these three tables without affecting the app,
-- which never relies on the anon key for them.
ALTER TABLE public.job_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mechanics ENABLE ROW LEVEL SECURITY;
