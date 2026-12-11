#!/usr/bin/env bash
# Smoke test for a deployed BITStag site. Usage: scripts/health-check.sh https://bits-tag.vercel.app
set -uo pipefail
SITE="${1:?site URL}"
fail=0

expect() { # path, expected status, [expected redirect target substring]
  local path="$1" want="$2" loc="${3:-}"
  local out code redirect
  out=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "$SITE$path") || out="000 "
  code="${out%% *}"
  redirect="${out#* }"
  if [[ "$code" != "$want" ]] || [[ -n "$loc" && "$redirect" != *"$loc"* ]]; then
    echo "FAIL $path: got $code ${redirect:+-> $redirect}, expected $want ${loc:+-> *$loc*}"
    fail=1
  else
    echo "ok   $path ($code)"
  fi
}

# The database check retries for a few minutes: a deploy may still be warming up.
health=""
for attempt in ${HEALTH_ATTEMPTS:-1 2 3 4 5}; do
  health=$(curl -sS --max-time 20 "$SITE/api/health" || true)
  if echo "$health" | grep -q '"ok":true'; then break; fi
  sleep 30
done
if echo "$health" | grep -q '"ok":true'; then
  echo "ok   /api/health $health"
else
  echo "FAIL /api/health: ${health:-no response}"
  echo "     If database_schema is older than app_needs_schema, run the 'Deploy database migrations' workflow for production."
  fail=1
fi

expect /login 200
expect /privacy 200
expect /terms 200
expect /manifest.webmanifest 200
expect / 307 /login
expect /profile 307 /login

exit $fail
