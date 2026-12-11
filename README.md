# BITStag

Find and connect with anyone on the BITS Pilani campus. A mobile-first web app
(installable PWA) on Next.js + Supabase. The full product brief lives outside
the repo; this README covers how the code is organised and how to run it.

**Status:** Phase 15 (fest mode, off until the admin turns it on). Phases 0 to 14 are merged; check-in, Wanted and fest mode are off until the admin turns them on in Admin > Features. Last security review: docs/security-review-phase12.md.

## Stack

- **App:** Next.js 16 (App Router) + TypeScript, PWA (manifest + service worker with an offline shell).
- **Backend:** Supabase (Postgres + RLS, Auth with Google, Storage, Realtime, Edge Functions, pg_cron), Mumbai region.
- **Hosting:** Vercel (preview per PR, production from `main`), functions in Mumbai (`bom1`).
- **Environments:** development (local Supabase), staging and production (one free Supabase project each). See [docs/setup.md](docs/setup.md).

## Layout

```
src/app/                 routes (placeholder home, /offline, manifest)
src/lib/                 shared code (env, Supabase clients, identity rules, feature flags)
public/sw.js             service worker (offline shell, Web Push display and taps)
supabase/functions/      send-push Edge Function (deployed by the db-deploy workflow)
supabase/migrations/     the schema, in order. The ONLY way the database changes
supabase/seed.sql        fictional local/staging data (2099 batch accounts)
supabase/seed-data/      boards.csv: 43 clubs and 18 departments (source for migration 0800)
tests/db/                database tests: RLS, limits, triggers
scripts/                 local DB test runner, student-directory import, generators
docs/setup.md            manual setup: Supabase, Google OAuth, Vercel, secrets
```

## Running locally

```bash
npm install
cp .env.example .env.local

# With Docker: the full local Supabase stack
npx supabase start          # prints the local URL and anon key for .env.local
npm run dev

# Checks
npm run lint
npm run typecheck
npm test                    # unit tests
npm run db:test:local       # DB tests on a throwaway Postgres (no Docker needed)
# or, with `npx supabase start` running:
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:db
```

## Database conventions

- **Migrations only.** Add a new file with `npx supabase migration new <name>`. Never edit an applied
  migration, and never change staging or production from the dashboard. With each new migration, update
  `EXPECTED_SCHEMA_VERSION` in `src/lib/schema-version.ts` (a unit test checks it).
- **RLS on every table**, no exceptions. A test fails if any table in `public` or `private` lacks RLS, or if a
  `public` table has no policy.
- **Two schemas.** `public` is reachable through the API and every table there has explicit policies.
  `private` is not exposed: secrets (BITStag codes, Wingtags, board key hashes, join codes), attempt logs and
  the student directory live there with RLS on and no policies.
- **Server-side rules.** Visibility masking, code redemption, rate limits and anything that creates a link
  run in `SECURITY DEFINER` functions with `set search_path = ''`. Clients never insert links, memberships
  or wing ties directly (RLS refuses).
- **Function privileges.** New functions in `private` must revoke `execute` from `public`. Only the policy
  helpers listed in migration `0900` are executable by signed-in users, and a test enforces the list.
- **Never log** BITStag codes, Wingtags, board keys or join codes.

## Feature flags

`public.feature_flags`, read by anyone, changed only by an admin:
`suggestions` (on), `intro_requests`, `wanted`, `checkin_status`, `boards`, `board_events`, `board_chat`,
`fest_mode` (all off). Flags are enforced in RLS too, so switching one off hides the data immediately.

Configurable values (Student ID regex, allowed domains, coordinator cap, chat retention, academic-year end,
quiet hours, push cap) live in `public.app_settings`.

## Runbook

Run SQL in the Supabase SQL editor of the right project. Until the admin area exists (Phase 4), these are
the manual equivalents; every action should also be noted in `public.audit_log`.

**Switch off a feature**

```sql
update public.feature_flags set enabled = false where key = 'wanted';
```

**Suspend a user** (they keep their data; signing out everywhere also revokes sessions)

```sql
update public.profiles set status = 'suspended' where id = '<user id>';
-- Then Authentication → Users → the user → "Sign out user" (or ban them there).
```

**Revoke a board's secret key**

```sql
update private.board_keys set revoked_at = now() where board_id = '<board id>';
```

**Rotate keys**

- Supabase anon/service keys: Project Settings → API → JWT keys → rotate, then update Vercel env vars and
  redeploy. Rotating the service key does not sign users out.
- Google OAuth secret: Google Cloud → Credentials → reset secret, then paste into Supabase → Auth → Google.
- Database password: Project Settings → Database → reset, then update the GitHub environment secret.

**Restore from backup**

- Paid plan: Database → Backups → pick a daily backup or a PITR timestamp → Restore. The project is briefly
  unavailable.
- Free plan: restore the latest dump into a fresh project with
  `psql "$DIRECT_URL" -f backup.sql`, then point Vercel at it. Take dumps with
  `npx supabase db dump --linked -f backup-$(date +%F).sql` (schema) and `--data-only` (data), and keep them
  somewhere private: they contain personal data.

**Housekeeping job.** `private.run_maintenance()` runs every 5 minutes via pg_cron (`bitstag-maintenance`):
it deletes expired check-ins and Wanted posts, expires intro requests, deletes board chat older than the
retention setting and prunes old attempt logs. Check it with `select * from cron.job_run_details order by
start_time desc limit 5;`.
