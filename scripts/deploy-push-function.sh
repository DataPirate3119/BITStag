#!/usr/bin/env bash
# Deploy the send-push Edge Function to one Supabase project (used by the
# "Deploy database migrations" workflow after each migration run).
# - Creates the project's Web Push (VAPID) keys once and stores them as
#   function secrets. They are never printed or committed.
# - Calls the function once, which registers its URL with the database, so
#   new notifications start going out as push.
# Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF in the environment.
set -euo pipefail
ref="${SUPABASE_PROJECT_REF:?}"

if ! supabase secrets list --project-ref "$ref" | grep -qw VAPID_PRIVATE_KEY; then
  keys="$(npx --yes web-push@3.6.7 generate-vapid-keys --json)"
  pub="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).publicKey)' "$keys")"
  priv="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).privateKey)' "$keys")"
  echo "::add-mask::$priv"
  supabase secrets set --project-ref "$ref" "VAPID_PUBLIC_KEY=$pub" "VAPID_PRIVATE_KEY=$priv" >/dev/null
  echo "Created Web Push keys for this project."
fi

supabase functions deploy send-push --project-ref "$ref" --no-verify-jwt --use-api

for attempt in 1 2 3 4 5 6; do
  if curl -fsS --max-time 20 "https://$ref.supabase.co/functions/v1/send-push" | grep -q '"publicKey":"'; then
    echo "send-push is live and registered."
    exit 0
  fi
  sleep 10
done
echo "send-push did not answer with a public key." >&2
exit 1
