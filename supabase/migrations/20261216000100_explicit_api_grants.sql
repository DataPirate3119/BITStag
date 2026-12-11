-- Give the API roles their table privileges explicitly.
--
-- Earlier migrations assumed Supabase's old default: every table in "public"
-- is granted to anon, authenticated and service_role, and each migration then
-- revokes what a table must not allow. Projects created since late 2026 no
-- longer get those defaults, so on staging and production the revokes had
-- nothing to take away and signed-in users could not read any table
-- ("permission denied for table profiles"). RLS still decides which rows
-- each person sees; these grants only let the request reach RLS.
--
-- This migration restores the old starting point, then replays every revoke
-- and column grant from earlier migrations in order, so the result is exactly
-- what the earlier migrations meant. On a database that still had the old
-- defaults it changes nothing.

-- Future tables and sequences in "public" (created by this migration role).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

-- The server-side admin role could also run every function before. anon and
-- authenticated keep exactly the function rights earlier migrations set.
alter default privileges in schema public grant execute on functions to service_role;
grant execute on all functions in schema public to service_role;

-- Replayed from earlier migrations, in order.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update ( display_name, student_id, branch_code, hostel_id, room_number, cgpa, hometown, birthday, photo_path, links_hidden, rotate_code_on_link, receive_intros, consent_at, onboarded_at ) on public.profiles to authenticated;
revoke insert, delete on public.profile_visibility from anon, authenticated;
revoke insert, update, delete on public.audit_log from anon, authenticated;
revoke update on public.blocks from anon, authenticated;
revoke insert, update on public.links from anon, authenticated;
revoke insert, delete on public.wings from anon, authenticated;
revoke insert, update on public.wing_members from anon, authenticated;
revoke update, delete on public.boards from anon, authenticated;
grant update (description, logo_path, short_name, chat_slow_mode_seconds, chat_announcement_only) on public.boards to authenticated;
revoke insert, update on public.board_members from anon, authenticated;
revoke update on public.profile_affiliations from anon, authenticated;
revoke update on public.board_roles from anon, authenticated;
revoke update on public.board_chat_messages from anon, authenticated;
grant update (deleted_at, deleted_by) on public.board_chat_messages to authenticated;
revoke update, delete on public.direct_messages from anon, authenticated;
grant update (read_at) on public.direct_messages to authenticated;
revoke update on public.posts from anon, authenticated;
grant update (caption, visibility) on public.posts to authenticated;
revoke insert, update, delete on public.intro_requests, public.intro_hops from anon, authenticated;
revoke update on public.wanted_posts from anon, authenticated;
revoke update on public.wanted_interests from anon, authenticated;
revoke insert, delete on public.notification_settings from anon, authenticated;
revoke insert, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke insert, update, delete on public.user_badges from anon, authenticated;
grant update (shown) on public.user_badges to authenticated;
revoke insert, update, delete on public.link_recaps from anon, authenticated;
revoke update (student_id, consent_at, onboarded_at) on public.profiles from authenticated;
revoke insert on public.reports from authenticated;
