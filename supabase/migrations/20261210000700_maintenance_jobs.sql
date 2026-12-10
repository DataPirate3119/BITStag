-- BITStag Phase 0: housekeeping that needs no secrets, run every 5 minutes.
-- Jobs that send pushes or email (event reminders, year recap, role
-- re-confirmation notices) run as Edge Functions in later phases.

create or replace function private.run_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checkins int;
  v_wanted int;
  v_intros int;
  v_chat int;
  v_attempts int;
  v_locks int;
  v_retention int := coalesce((private.setting('board_chat_retention_days'))::int, 90);
begin
  -- Check-ins: no history is kept after expiry.
  delete from public.checkins where expires_at <= now();
  get diagnostics v_checkins = row_count;

  -- Wanted posts are deleted once they expire (interests cascade).
  delete from public.wanted_posts where expires_at <= now();
  get diagnostics v_wanted = row_count;

  update public.intro_requests set status = 'expired', decided_at = now()
  where status = 'pending' and expires_at <= now();
  get diagnostics v_intros = row_count;

  delete from public.board_chat_messages where created_at < now() - make_interval(days => v_retention);
  get diagnostics v_chat = row_count;

  -- Attempt logs only matter for the rolling 24-hour limits; keep 30 days for
  -- abuse review.
  delete from private.code_attempts where created_at < now() - interval '30 days';
  get diagnostics v_attempts = row_count;
  delete from private.attempt_locks where locked_until < now();
  get diagnostics v_locks = row_count;

  return jsonb_build_object(
    'checkins', v_checkins, 'wanted', v_wanted, 'intros_expired', v_intros,
    'board_chat', v_chat, 'attempts', v_attempts, 'locks', v_locks
  );
end;
$$;
revoke execute on function private.run_maintenance() from public, anon, authenticated;

-- Schedule with pg_cron where it exists (all hosted Supabase projects). Plain
-- Postgres used by local tests does not ship pg_cron, so this is skipped there.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('bitstag-maintenance', '*/5 * * * *', 'select private.run_maintenance()');
  end if;
end;
$$;
