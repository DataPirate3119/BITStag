-- BITStag Phase 0: function privileges in "private".
--
-- Postgres grants EXECUTE on new functions to PUBLIC by default, and a
-- schema-level ALTER DEFAULT PRIVILEGES cannot take that away. So: revoke
-- everything here, then grant back only the small helpers that RLS policies
-- call. Trigger functions need no grant to fire.
--
-- RULE FOR LATER MIGRATIONS: every new function in "private" must end with
--   revoke execute on function private.<name>(...) from public;
-- and is granted to authenticated only if a policy calls it. The test
-- tests/db/rls-coverage.test.ts fails if anything else is executable.

revoke execute on all functions in schema private from public, anon, authenticated;

grant execute on function
  private.has_role(public.app_role),
  private.is_admin(),
  private.is_staff(),
  private.flag_enabled(text),
  private.is_blocked_between(uuid, uuid),
  private.are_linked(uuid, uuid),
  private.is_link_participant(uuid),
  private.board_role(uuid),
  private.is_board_member(uuid),
  private.is_board_coordinator(uuid),
  private.follows_board(uuid),
  private.board_is_live(uuid),
  private.event_board(uuid),
  private.can_rsvp(uuid),
  private.can_read_board_channel(uuid, text),
  private.can_post_board_channel(uuid, text),
  private.is_intro_intermediary(uuid),
  private.wanted_author(uuid),
  private.is_coordinator_of_folder(text)
to authenticated;

grant execute on all functions in schema private to service_role;
