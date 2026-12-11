-- BITStag Phase 16: fixes from the final security pass
-- (docs/security-review-phase16.md).

-- ---------------------------------------------------------------------------
-- 1. Signed-out visitors never write, and nobody but the owner can TRUNCATE
--    (TRUNCATE skips RLS). The API never offered these, but the grants were
--    there since 20261216000100 granted "all". Future tables start the same.
-- ---------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon;
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated;

-- ---------------------------------------------------------------------------
-- 2. "I'm interested" is capped at 30 a day, so nobody can flood posters'
--    notifications by tapping every post.
-- ---------------------------------------------------------------------------
create or replace function private.limit_wanted_interest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('wanted-interest:' || new.user_id::text, 0));
  new.created_at := clock_timestamp();
  if (select count(*) from public.wanted_interests
      where user_id = new.user_id and created_at > now() - interval '24 hours') >= 30 then
    raise exception 'You can say you''re interested 30 times a day' using errcode = '23514', hint = 'wanted_interest_limit';
  end if;
  return new;
end;
$$;
drop trigger if exists wanted_interests_limit on public.wanted_interests;
create trigger wanted_interests_limit before insert on public.wanted_interests
  for each row execute function private.limit_wanted_interest();
revoke execute on function private.limit_wanted_interest() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Accepting a Wanted interest never links with a suspended or deleted
--    account (the poster sees it as declined).
-- ---------------------------------------------------------------------------
create or replace function public.decide_wanted_interest(p_post uuid, p_user uuid, p_accept boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  i public.wanted_interests;
begin
  if not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  select wi.* into i from public.wanted_interests wi
  join public.wanted_posts p on p.id = wi.post_id
  where wi.post_id = p_post and wi.user_id = p_user and wi.status = 'pending'
    and p.author_id = v_me and p.removed_at is null and p.expires_at > now()
  for update of wi;
  if i.post_id is null or not private.flag_enabled('wanted') then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if not coalesce(p_accept, false) or private.is_blocked_between(v_me, p_user)
     or not exists (select 1 from public.profiles where id = p_user and status = 'active') then
    update public.wanted_interests set status = 'declined' where post_id = p_post and user_id = p_user;
    return jsonb_build_object('ok', true, 'accepted', false);
  end if;
  update public.wanted_interests set status = 'accepted' where post_id = p_post and user_id = p_user;
  insert into public.links (user_a, user_b, origin)
  values (least(v_me, p_user), greatest(v_me, p_user), 'wanted')
  on conflict (user_a, user_b) do nothing;
  insert into public.notifications (user_id, kind, payload)
  values (p_user, 'wanted_accepted', jsonb_build_object('post_id', p_post, 'user_id', v_me));
  return jsonb_build_object('ok', true, 'accepted', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. People in the middle of an introduction chain who were asked to pass it
--    on can report it too (before: only the requester and the target).
-- ---------------------------------------------------------------------------
create or replace function public.file_report(
  p_kind public.report_target, p_target text, p_reason text, p_impersonation boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_target text := btrim(coalesce(p_target, ''));
  v_id uuid;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 or char_length(v_target) < 1 or char_length(v_target) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_kind = 'user' and v_target = v_me::text then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  -- The target must exist, and a message only by one of its two people.
  if not (case p_kind
      when 'user' then exists (select 1 from public.profiles where id::text = v_target)
      when 'message' then exists (select 1 from public.direct_messages
                                  where id::text = v_target and v_me in (user_a, user_b))
      when 'profile_prompt' then exists (select 1 from public.profile_prompts
                                         where user_id::text = split_part(v_target, ':', 1)
                                           and position::text = split_part(v_target, ':', 2))
      when 'post' then exists (select 1 from public.posts where id::text = v_target)
      when 'wanted_post' then exists (select 1 from public.wanted_posts where id::text = v_target)
      when 'announcement' then exists (select 1 from public.announcements where id::text = v_target)
      when 'board' then exists (select 1 from public.boards where id::text = v_target)
      when 'board_chat_message' then exists (select 1 from public.board_chat_messages where id::text = v_target)
      when 'board_event' then exists (select 1 from public.board_events where id::text = v_target)
      when 'pinned_link' then exists (select 1 from public.pinned_links where id::text = v_target)
      when 'intro_request' then exists (select 1 from public.intro_requests r
                                        where r.id::text = v_target
                                          and (v_me in (r.requester_id, r.target_id)
                                               or exists (select 1 from public.intro_hops h
                                                          where h.request_id = r.id and h.intermediary_id = v_me
                                                            and h.status <> 'waiting')))
      else false
    end) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  -- One open report per person per target.
  if exists (select 1 from public.reports
             where reporter_id = v_me and target_kind = p_kind and target_id = v_target and status = 'open') then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if (select count(*) from public.reports
      where reporter_id = v_me and created_at > now() - interval '24 hours') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  insert into public.reports (reporter_id, target_kind, target_id, is_impersonation, reason)
  values (v_me, p_kind, v_target, coalesce(p_impersonation, false), v_reason)
  returning id into v_id;

  -- Alert every admin (push and email follow in Phase 6).
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'new_report', jsonb_build_object('report_id', v_id, 'kind', p_kind)
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  where r.role = 'admin';
  return jsonb_build_object('ok', true, 'report_id', v_id);
end;
$$;
