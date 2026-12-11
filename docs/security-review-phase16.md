# Security review: final pass before wider release (Phase 16)

Scope: everything added since the Phase 12 review: check-in and Wanted
(`20261226000100`), the shareable card (`20261227000100`) and fest mode
(`20261228000100`), with their server actions, pages and push texts. On top of
that, whole-schema sweeps of grants, `search_path` and anon access, a
dependency audit and a re-read of the items earlier reviews left open.
Read-only audit first; the fixes are in `20261229000100_final_security_pass.sql`.

## Fixed in this phase

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | `20261216000100` granted `all` on public tables to `anon` and `authenticated`, then revoked writes table by table. Signed-out visitors kept INSERT/UPDATE/DELETE grants on most tables, and both roles kept TRUNCATE, which skips RLS. The Supabase API offers neither TRUNCATE nor writes without a matching policy, so this was not reachable, but one missed policy would have been. | Revoked writes from `anon` and TRUNCATE/REFERENCES/TRIGGER from both roles, on every table and in default privileges, so future tables start locked. New sweep tests fail if any of it comes back. |
| Low | "I'm interested" had no rate limit, so one account could notify every Wanted poster. | 30 a day per person, serialised per person (hint `wanted_interest_limit`). Test added. |
| Low | Accepting a Wanted interest could link with an account suspended after it tapped "I'm interested". | Accepting now needs an active account and a valid caller; otherwise it counts as declined. Test added. |
| Low | Only the requester and the target could report an introduction (left open in Phase 12). | People in the chain who were asked to pass it on can report it too; people further down, who haven't seen it, still can't. Test and a Report button added. |

## New whole-schema checks (`tests/db/security-sweep.test.ts`)

- Every SECURITY DEFINER function in `public` and `private` pins `search_path`.
- Signed-out visitors can run exactly one function, `schema_version`, which backs the unauthenticated health check.
- Signed-out visitors can write to no table, and no API role can TRUNCATE.
- A table created after these migrations is not writable by `anon` and not truncatable.

These sit beside the existing RLS coverage tests: RLS on every table, a policy on every public table, and an allow-list of private helpers callable by signed-in users.

## Checked, no change needed

**Check-in**
- Users can write only the place and the "open to meet" tick. The times come from a trigger, and the column grants refuse `expires_at`.
- Reads are limited to the owner and linked, unblocked people while the flag is on and the check-in is live. `linked_checkins` also drops suspended accounts.
- Alerts go only to linked people with the setting on, once per 2 hours per person. The place stays off the lock screen unless previews are on.

**Wanted**
- Posts are 140 characters and expire after 2 or 24 hours.
- Limits are 2 live posts and 5 a day, under a per-author lock.
- The word filter is admin-editable. It works on whole words and treats each pattern as plain text: it strips everything but letters, so there is no regex injection.
- Only the author sees who is interested; blocked people are left out both ways.
- Accepting creates a link only through `decide_wanted_interest`, which checks the poster, the post and blocks. Direct updates on interests are revoked.
- The admin can delete any post from the report queue (`admin_delete_content`).

**Share card**
- `my_share_card` returns only fields visible to a stranger: name, photo, branch and open-to chips. It never returns a code. A test checks this.
- The live code is fetched only after the tick box and its warning. It rides in the URL fragment, so it never reaches a server or a log.
- Board join codes come from `board_manage`, which returns nothing to non-coordinators.
- The board page's `#j=` prefill accepts only 4 to 20 letters and digits, then clears the fragment.
- The card is drawn on a canvas in the browser. There is no new endpoint and no new dependency. The live QR on My BITStag is still never exported.

**Fest mode**
- Writes go only through `admin_set_fest`. That needs an admin with a second factor, and it is audited.
- Colours must match `^#[0-9a-f]{6}$` in the database and again in `festCss` before they reach the inline `<style>`, so the colours can't inject CSS. They must also pass WCAG AA in the admin action.
- Badges show only while the flag is on and the fest is running, and only to viewers who can see the profile. They are cleared when the dates change and hourly after the end.
- `fest_badges` is readable only by its owner.
- The optional heads-up goes only to people who turned fest updates on.

**App layer**
- Every new server action calls `requireOnboarded()`, validates its input with zod or strict patterns, and leaves authorisation to RLS or the database functions. None of them takes a user id from the client for writes.
- No new `dangerouslySetInnerHTML`. User text renders as React text.

**Dependencies**
- `npm audit --omit=dev` found 0 vulnerabilities on `package-lock.json`, the lockfile CI and Vercel install from (`npm ci`).
- No packages were added in Phases 13 to 16.

**Headers**
- The CSP from Phase 8 still applies. `style-src 'unsafe-inline'` already existed for Next.js and is what the fest `<style>` relies on.

## Release readiness

The pilot core and all later phases are merged. What remains is on the owner's side, and none of it is code:

- **Google OAuth consent screen:** publish it. While it is in testing, only test users can sign in.
- **Admin:** make your account admin with the SQL step in `docs/setup.md`, then set up the authenticator.
- **Student list:** upload it in Admin > ID checks.
- **Boards:** issue board keys in Admin > Boards and send them to clubs.
- **Features:** turn on board chat, check-in, Wanted and fest mode in Admin > Features when you want them.

## Validation summary

- **Completed:**
  - read-through of the three new migrations and their actions and pages
  - whole-schema sweeps, now kept as tests
  - npm audit
  - re-check of the Phase 12 open item
- **Retried:** the sweep queries, after the first run listed `schema_version` (allowed, documented) and the broad anon grants (fixed).
- **Partial confidence:**
  - Realtime channel authorisation is covered by RLS tests on the shim, not against hosted Realtime.
  - The canvas export depends on Supabase Storage sending CORS headers for photos. If it doesn't, the card falls back to initials; there is no security impact.
- **Not covered:**
  - live penetration testing of the hosted project
  - Vercel and Supabase dashboard settings, which this environment can't reach

  Residual risk is low; these are configuration areas.
- **Overall confidence:** high for database authorisation, medium-high for the app layer.
