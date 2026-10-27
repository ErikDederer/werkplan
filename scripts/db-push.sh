#!/bin/sh
# Applies pending supabase/migrations to the project in SUPABASE_DB_URL_MIGRATE
# (direct connection, port 5432). Extra args are passed through, e.g.
# `npm run db:push -- --dry-run`.
set -e
if [ -f .env.local ]; then
  set -a
  . ./.env.local
  set +a
fi
if [ -z "$SUPABASE_DB_URL_MIGRATE" ]; then
  echo "SUPABASE_DB_URL_MIGRATE ist nicht gesetzt (siehe .env.example)." >&2
  exit 1
fi
exec supabase db push --db-url "$SUPABASE_DB_URL_MIGRATE" "$@"
