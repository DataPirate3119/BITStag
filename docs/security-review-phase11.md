# Security review: board member chat (Phase 11)

Scope: migration `20261224000100_board_chat.sql`, the chat table and policies
from `20261210000400_boards.sql`, the chat server actions in
`src/app/(main)/boards/board-actions.ts`, `BoardThread` (Realtime client),
the chat page, and the `board_chat` push text. The `board_chat` flag stays
off until the admin turns it on.

## Fixed in this phase

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | Coordinators could edit chat rows directly (`deleted_at`, `deleted_by`), add mutes and change slow mode or announcement-only with plain table writes, so none of it reached the audit log, and `deleted_by` could name anyone. | Direct writes revoked. Deleting, muting, unmuting and chat settings go through functions that check the coordinator role and write an audit entry. |
| Medium | A first version of the chat loader sent the list of people who had blocked you, to hide their messages, which would have told you who blocked you. Caught in review before release. | Only people *you* blocked are hidden from you; who blocked you is never sent. |
| Low | The 10-a-minute limit and slow mode counted without a lock, so parallel sends could pass. Senders could also set `created_at`. | Per-author lock; the database stamps `created_at`. |
| Low | Chat alerts could arrive for every single message. | At most one unread alert per board and channel (and none within 30 minutes of the last), only for people who turned alerts on for that board, never with message text. |

## Checked, no change needed

- **Who can read.** RLS lets a row through only while the flag is on, the board is active, and you are a member (General) or coordinator (Coordinators). Supabase Realtime applies the same policy to each change it sends, so leaving, being removed or banned stops delivery at once, including on an open page.
- **Who can post.** Members of the channel who aren't muted; General only for coordinators while announcement-only is on. Mutes can't target coordinators and last 10 minutes to 30 days.
- **No side doors.** Being in a chat creates no link and no DM access (DMs still require a link). Members see each other's names, as the join notice says. Suspended accounts are left out of the member list.
- **Reports.** Any message can be reported (`board_chat_message` was already a report target and an admin removal target).
- **Retention.** The five-minute maintenance job deletes messages after `board_chat_retention_days` (90).
- **Rendering.** Messages are rendered as React text; no HTML sinks.

## Limits to know

- A coordinator's soft delete reaches open pages on their next load (Realtime only sends rows the viewer can read, and a hidden row no longer is). Authors' own deletes disappear live.
- The page loads the latest 150 messages; older ones are kept until retention but not paged yet.
