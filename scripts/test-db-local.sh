#!/usr/bin/env bash
# Run the database tests against a throwaway local Postgres (no Docker needed).
# Applies tests/db/supabase-shim.sql, every migration in order, then seed.sql,
# and runs `npm run test:db` against it. Requires Postgres 15+ binaries on PATH
# (initdb, pg_ctl) and the pgcrypto extension.
#
# With Docker available, prefer the real thing:
#   npx supabase db start && DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
export PATH="$PGBIN:$PATH"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
OS_USER="$(id -un)"

cleanup() { run_pg "'$PGBIN/pg_ctl' -D '$WORK/data' -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

run_pg() { if [ "$OS_USER" = root ]; then su postgres -c "$*"; else bash -c "$*"; fi; }

if [ "$OS_USER" = root ]; then chown postgres "$WORK"; fi
run_pg "'$PGBIN/initdb' -D '$WORK/data' -U postgres -A trust >/dev/null"
run_pg "'$PGBIN/pg_ctl' -D '$WORK/data' -o '-p $PORT -k $WORK -c listen_addresses=127.0.0.1' -l '$WORK/log' start -w >/dev/null"

export DATABASE_URL="postgresql://postgres@127.0.0.1:$PORT/postgres"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q)

"${PSQL[@]}" -f "$ROOT/tests/db/supabase-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "applying $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
"${PSQL[@]}" -f "$ROOT/supabase/seed.sql"
echo "migrations and seed applied cleanly"

cd "$ROOT"
npm run test:db -- "$@"
