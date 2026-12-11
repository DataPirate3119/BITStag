# BITStag setup: what has to be done by hand

Phase 0 ships code only. Nothing below has been created yet; each step needs
the owner's accounts. Do them in order.

## 1. Supabase projects (two free projects, both in Mumbai)

1. Create a Supabase organisation on the Free plan, then two projects in region
   **South Asia (Mumbai)**: `bitstag-staging` and `bitstag-prod` (the free plan
   allows two active projects). Development runs on a laptop with
   `npx supabase start`. Save each database password in a password manager.
2. In each project: Database → Backups. Daily backups are on for every paid
   plan; on the free plan, export with `supabase db dump` on a schedule (see
   the runbook in the README). Turn on Point-in-Time Recovery for production
   when the project moves to a paid plan.
3. Apply the schema with the "Deploy database migrations" workflow (below) or
   locally: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
4. Make yourself admin once you have signed in for the first time:
   `insert into public.user_roles (user_id, role) select id, 'admin' from auth.users where email = '<your email>';`
   (SQL editor of that project, one time only. Further role changes go through the admin area.)

## 2. Google sign-in

1. Google Cloud console → a new project "BITStag" → OAuth consent screen:
   type **External** (no Workspace admin approval needed), app name BITStag,
   support email = your BITS address, scopes `openid`, `email`, `profile`.
2. Credentials → OAuth client ID → Web application. Authorised redirect URIs:
   `https://<project-ref>.supabase.co/auth/v1/callback` for each of the three
   projects, plus `http://127.0.0.1:54321/auth/v1/callback` for local.
3. Supabase → Authentication → Providers → Google: paste client ID and secret
   (each project). Turn **off** email sign-up. Set Site URL to the app's URL and
   add `<app url>/auth/callback` to Redirect URLs.
4. The domain restriction (`pilani.bits-pilani.ac.in`) is enforced by the
   database trigger `private.enforce_auth_email_domain`, so a Google account
   from any other domain cannot create an account even if the UI is bypassed.

## 3. Vercel (hosting)

1. Import `DataPirate3119/BITStag` into Vercel (Hobby plan). Framework: Next.js.
   `vercel.json` pins functions to Mumbai (`bom1`), next to the database.
2. Environment variables (Settings → Environment Variables):

   | Variable | Production | Preview | Development |
   | --- | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging URL | dev URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | prod anon key | staging anon key | dev anon key |
   | `NEXT_PUBLIC_APP_ENV` | `production` | `staging` | `development` |
   | `NEXT_PUBLIC_SUPPORT_EMAIL` | support address | same | same |
   | `SUPABASE_SERVICE_ROLE_KEY` (later phases, server only) | prod | staging | dev |

   Every pull request gets a preview deployment against **staging**. Merges to
   `main` deploy production. A separate `staging` branch (optional) can get its
   own domain under Settings → Domains.
3. Never put the service-role key in a `NEXT_PUBLIC_` variable.

## 3b. Publishing the Google sign-in app

Until it is published, only "test users" listed on the Audience page can sign
in. To publish, fill in Google Auth Platform → Branding:

- App home page: the production URL (`https://bits-tag.vercel.app`)
- Privacy policy: `<url>/privacy`; Terms of service: `<url>/terms`
- Authorized domains: `bits-tag.vercel.app` and `supabase.co`

Then Audience → Publish app. Name/email-only sign-in needs no Google review.

## 4. Deploying migrations from GitHub

Repo → Settings → Environments: create `staging` and `production` (add
yourself as a required reviewer on production). In each, add secrets:
`SUPABASE_ACCESS_TOKEN` (Supabase account → Access tokens),
`SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`. Then Actions → "Deploy database
migrations" → Run workflow. After that, merges to `main` that change
`supabase/migrations` migrate **staging** automatically and then queue
**production**, which waits for your approval (GitHub emails you; approve it
in the run). Approve promptly: Vercel deploys the app from `main` straight
away, and the app needs the new schema.

The "Production health check" workflow runs after every production deploy,
after every database deploy and every 6 hours. It opens the live site, checks
the main pages, and compares the database schema with what the app needs
(`/api/health`). A red run means production needs attention; its log says what.

## 5. Student ID verification list

The email-to-ID lists are personal data. They are never committed (the
`.gitignore` blocks `student-data/` and `*-emails.csv`). To load them into a
project's private table:

```bash
# Dry run: checks the file and prints counts only
npm run import:students -- /path/to/2026-batch-emails.csv --dry-run
# Import (direct connection string from Supabase → Connect → "Direct connection")
DATABASE_URL='postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres' \
  npm run import:students -- /path/to/2026-batch-emails.csv
```

Easiest: sign in as admin, open **Admin → ID checks**, and upload the CSV
there (columns `student_id` or `BITS ID`, `name`, `email`). Everyone whose
email, Student ID and name match is verified automatically, including people
who signed up before the upload; only mismatches stay in the queue.

The command line import below does the same. The CSV needs `email` and
`student_id` columns, plus `name` for the name check. Load production and staging only with the real list; dev and local
use the fictional 2099 accounts from `supabase/seed.sql`. For the 2022 to 2025
mailing list, export it to CSV with the same two column names first.

## 6. Later phases (listed here so nothing is forgotten)

- **Web Push (Phase 6):** automatic, nothing to do. On each deploy the
  db-deploy workflow creates the VAPID keys once (stored only as Edge Function
  secrets), deploys the `send-push` function, and calls it once so it
  registers itself with the database. The database calls it through `pg_net`
  for each new notification, and `pg_cron` sends quiet-hours summaries every
  30 minutes. Both extensions are available on the free plan.
- **Sentry (confirmed in the brief):** create a project, then add `SENTRY_DSN`
  to Vercel. The SDK is added with PII scrubbing when the first screens land.
- **Custom domain:** add it in Vercel, then update Supabase Site URL and the
  Google OAuth redirect list.

## Make yourself the admin

Roles are data, not schema, so this is the one thing you add by hand in the
Supabase SQL editor (do it on production, and on staging if you want to try
the admin area there). Sign in to BITStag once first, then run, with your own
address:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where email = 'your-address@pilani.bits-pilani.ac.in';
```

Then open Settings → "Open the admin area" (or `/admin`). The first time, it
shows a QR code: scan it with an authenticator app (Google Authenticator,
Microsoft Authenticator, 1Password…) and enter the 6-digit code. After that,
each new sign-in asks for a code before the admin area opens. Admin powers do
not work in the database without this second step.

Moderators are added from the admin area (Users → a person → Make moderator).
