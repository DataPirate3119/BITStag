# Security review: introduction requests (Phase 12)

Scope: migration `20261225000100_intro_requests.sql`, the intro tables and
policies from `20261210000500_social.sql`, `src/app/(main)/intro-actions.ts`,
the `/intros` page, the finder's "Ask for an introduction" form and the
intro notification texts.

## Fixed in this phase

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | Because the request checks that each step is a real link, a requester could have used crafted chains to test whether a person who hides their links is linked with someone. | Everyone in between must be someone the finder could show the requester (not hiding links, not blocked, active). Test added. |

## Checked, no change needed

- **Writes only through functions.** Direct inserts and updates on `intro_requests` and `intro_hops` are revoked; the functions check the caller's role in the request.
- **Consent at every hop.** Only the current hop's person can pass or decline; later hops and the target can't see the request until it reaches them (RLS on `reached_target_at` and hop status). Each pass re-checks the onward link, blocks and opt-out.
- **What the requester learns.** Only "waiting", "accepted", "not accepted", "expired" or "cancelled". A decline, a broken link and a block all end as "not accepted" with the same notification. The requester can't read hops.
- **Limits.** 3 new requests per person per 24 hours (serialised per person), one pending per requester and target, up to 3 people in between, 280-character message, 7-day expiry by the maintenance job.
- **Opt-out and blocks.** "Take introduction requests" (Links page) turns off being asked, passing on or receiving. Blocks between the requester and target or along the chain stop the request, before and during.
- **Accepting** creates a link with origin `intro` only after the target's explicit tap, and only if neither has blocked the other.
- **Display.** People are shown through `person_card`, so hidden names and photos stay hidden. Messages render as React text.
- **Reports.** The final person can report a request. People in between can decline instead (the report function only accepts the requester or target; widening it is left for the final security pass).
