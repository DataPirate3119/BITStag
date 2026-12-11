# Security review: BITSboards core (Phase 9)

Scope: migration `20261222000100_boards_core.sql` (every new function, trigger,
storage policy and grant), the board tables' existing policies from
`20261210000400_boards.sql`, the server actions in
`src/app/(main)/boards/board-actions.ts`, the new pages and components, and
the push and notification text for the three new notification kinds.

## Fixed in this phase

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | Coordinators could update any column of an announcement. Back-dating `created_at` dodged the 2-a-day limit (and its notifications), `image_path` could point at another board's image, and `removed_at` could be cleared. | Coordinators can only change `title` and `body`. Test added. |
| Low | Two announcements posted at the same moment could both pass the daily count. | The limit check takes a per-board lock. Test added. |
| Low | Coordinators could set a role request's status directly, skipping the function that grants the role and writes the audit entry. | Direct updates revoked; decisions go through `decide_role_request`. Test added. |

## Checked, no change needed

- **Secret keys.** 16 characters from a 31-letter alphabet (about 79 bits), made with rejection sampling. Only a SHA-256 hash is stored and the key is shown once. Claims are serialised per person, limited to 5 wrong tries per board and 20 a day per person, and a key switches itself off after 20 wrong tries in total (admins are notified; a coordinator or admin issues a new one). A key the admin revoked can only be reissued by an admin.
- **Coordinator cap and founder.** The cap (6) is checked under a per-board lock in claim and promotion. The founder can't be demoted, removed, banned or leave without handing over first; only the founder can hand over.
- **Join codes.** Same attempt limits as linking codes; joining needs an enabled code and no ban. Only coordinators see the code (`board_manage`); the public board page never includes it.
- **Admin functions** check `is_admin()`, which needs the admin role and a second factor (`aal2`).
- **Membership privacy.** The public member list only shows members whose clubs or departments field is public, who are listed, and who haven't blocked you. Verified-role badges on profiles follow the same field visibility. Followers are private; only counts are shown.
- **Announcements and images.** Only followers, members, coordinators and staff can read them; images live in `<board id>/` (checked by the app and the database) and are signed only for those readers. Deleted announcements queue their image for the cleanup job.
- **Server actions** all call `requireOnboarded()`, validate ids and lengths with zod, and rely on RLS or SECURITY DEFINER checks for authorisation. Error messages don't leak database detail.
- **Rendering.** All board text is rendered as React text; no new HTML sinks. Notification links are built from database payloads to on-site paths.
- `npm audit --omit=dev`: 0 vulnerabilities.

## Accepted risks

- Anyone can switch off a board's key by making 20 wrong guesses (spread over at least 4 accounts). This is the brief's rule; the admin is notified and a new key takes one tap.
- Coordinators are listed on the board page regardless of their profile's club visibility, because running a board is a public role. Members are told before joining that other members see their name and photo.
- Board logos are not shown yet: the logo bucket is readable only by coordinators. Boards use a lettered crest until logo upload ships.
