# Security review before the pilot (Phase 8)

Scope: every migration (RLS, SECURITY DEFINER functions, grants, storage
policies), all server actions, `src/proxy.ts` and the auth callback, the
`send-push` Edge Function, `public/sw.js`, response headers, rendering sinks,
and `npm audit` on `package-lock.json`.

## Fixed in this phase

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | Push subscriptions accepted any `https://` endpoint, so the push function (which runs with the service role) could be made to send requests to arbitrary servers. | Endpoints must be on the browsers' push services (FCM, Mozilla, Apple, Windows). Others are refused, and existing ones removed. |
| Medium | A verified person could rename themselves to someone else's name and keep the verified mark; a matching Google account name also let any display name through at sign-up. | The shown name must match the student list. Renaming a verified profile is checked again; a mismatch goes to the admin queue and removes the mark until approved. |
| Medium | No Content Security Policy. | CSP added: scripts and styles from this site only, data and images from this site and the Supabase project, no frames, no plugins, `frame-ancestors 'none'`. |
| Low | `photo_path` could be set through the API to a file outside the person's own folder (the app checked this, the database did not). | Database check added. |
| Low | The service worker accepted `//host` as an "on-site" path when opening a tapped notification (only our server can send pushes, so not exploitable today). | Only single-slash paths are accepted. |

## Checked, no change needed

- RLS is on for every table in `public` and `private` (test `rls-coverage`). Every SECURITY DEFINER function sets `search_path`, and only `schema_version()` is callable by `anon`.
- Admin and moderator powers need the admin or moderator role and a second factor (`aal2`). The role table can only be changed by an admin.
- Signed-in users can't write `student_id`, `onboarded_at`, `consent_at`, `id_verification` or `status` directly; onboarding goes through `complete_onboarding`.
- Code and Wingtag redemption are rate limited and serialised per sender. The finder is rate limited and capped.
- Post, avatar and message visibility is enforced in the database and in storage policies; the app only hands out short-lived signed URLs.
- The auth callback only redirects to on-site paths (`safeNextPath`). Sign-out by link only works for accounts with no usable profile.
- The only `dangerouslySetInnerHTML` renders the QR library's SVG of our own URL.
- `npm audit --omit=dev`: 0 vulnerabilities. Deploy secrets are used only on pushes to `main` and manual runs, never on pull requests.
