-- BITStag Phase 13: check-in status and Wanted (flags checkin_status and
-- wanted stay OFF until the admin turns them on).
--
-- Check-in: a fixed campus place and an optional "open to meet", seen by
-- linked people only, 2 hours, one at a time, no history (the maintenance
-- job deletes expired rows). Wanted: short campus-wide requests that expire
-- after 2 or 24 hours; "I'm interested" sends the poster a request, and
-- accepting it links the two people.

-- ---------------------------------------------------------------------------
-- Check-in
-- ---------------------------------------------------------------------------
-- Only the place and the "open to meet" tick can be set; times come from the
-- trigger.
revoke insert, update on public.checkins from anon, authenticated;
grant insert (user_id, place_id, open_to_meet), update (place_id, open_to_meet) on public.checkins to authenticated;

-- Linked people's live check-ins, newest first.
create or replace function public.linked_checkins()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('checkin_status')) then '[]'::jsonb else
    coalesce(jsonb_agg(private.person_card((select auth.uid()), c.user_id) || jsonb_build_object(
      'place', p.name, 'open_to_meet', c.open_to_meet, 'since', c.created_at, 'until', c.expires_at)
      order by c.created_at desc), '[]'::jsonb) end
  from public.checkins c
  join public.campus_places p on p.id = c.place_id
  where c.expires_at > now()
    and c.user_id <> (select auth.uid())
    and private.are_linked(c.user_id, (select auth.uid()))
    and not private.is_blocked_between(c.user_id, (select auth.uid()))
    and exists (select 1 from public.profiles pr where pr.id = c.user_id and pr.status = 'active');
$$;

-- "Open to meet" check-ins alert linked people who turned check-in alerts on
-- (off by default), at most once per person per 2 hours.
create or replace function private.notify_checkin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.open_to_meet or (tg_op = 'UPDATE' and old.open_to_meet and old.place_id = new.place_id) then
    return null;
  end if;
  insert into public.notifications (user_id, kind, payload)
  select s.user_id, 'checkin', jsonb_build_object('user_id', new.user_id, 'place', (select name from public.campus_places where id = new.place_id))
  from public.notification_settings s
  where s.checkins
    and s.user_id <> new.user_id
    and private.are_linked(s.user_id, new.user_id)
    and not private.is_blocked_between(s.user_id, new.user_id)
    and not exists (select 1 from public.notifications n
                    where n.user_id = s.user_id and n.kind = 'checkin'
                      and n.payload ->> 'user_id' = new.user_id::text
                      and n.created_at > now() - interval '2 hours');
  return null;
end;
$$;
drop trigger if exists checkins_notify on public.checkins;
create trigger checkins_notify after insert or update on public.checkins
  for each row execute function private.notify_checkin();

-- ---------------------------------------------------------------------------
-- Wanted
-- ---------------------------------------------------------------------------
-- A basic word filter (the admin can extend it in app_settings).
insert into public.app_settings (key, value, description) values
  ('wanted_blocked_words', '["fuck","shit","bitch","bastard","asshole","dick","cunt","slut","whore","chutiya","bhenchod","madarchod","behenchod","gaand","randi","harami","bsdk"]'::jsonb,
   'Words a Wanted post may not contain (lower case, whole words)')
on conflict (key) do nothing;

create or replace function private.wanted_text_ok(p_body text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from jsonb_array_elements_text(coalesce(private.setting('wanted_blocked_words'), '[]'::jsonb)) w
    where lower(p_body) ~ ('(^|[^a-z])' || regexp_replace(lower(w), '[^a-z]', '', 'g') || '([^a-z]|$)')
  );
$$;

create or replace function private.prepare_wanted_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('wanted:' || new.author_id::text, 0));
  new.body := btrim(new.body);
  new.created_at := clock_timestamp();
  new.expires_at := new.created_at + make_interval(hours => new.duration_hours);
  new.removed_at := null;
  if not private.wanted_text_ok(new.body) then
    raise exception 'Please keep it friendly' using errcode = '23514', hint = 'wanted_language';
  end if;
  if (select count(*) from public.wanted_posts
      where author_id = new.author_id and expires_at > now() and removed_at is null) >= 2 then
    raise exception 'You can have 2 active Wanted posts at a time' using errcode = '23514', hint = 'wanted_active_limit';
  end if;
  if (select count(*) from public.wanted_posts
      where author_id = new.author_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You can post 5 Wanted posts a day' using errcode = '23514', hint = 'wanted_daily_limit';
  end if;
  return new;
end;
$$;

-- Live posts, newest first, with what this viewer needs.
create or replace function public.list_wanted(p_category text default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('wanted')) then '[]'::jsonb else
    coalesce(jsonb_agg(jsonb_build_object(
      'id', w.id, 'category', w.category, 'body', w.body, 'created_at', w.created_at, 'expires_at', w.expires_at,
      'author', private.person_card((select auth.uid()), w.author_id),
      'mine', w.author_id = (select auth.uid()),
      'my_interest', (select i.status from public.wanted_interests i where i.post_id = w.id and i.user_id = (select auth.uid())),
      'interests', case when w.author_id = (select auth.uid()) then (
        select coalesce(jsonb_agg(private.person_card((select auth.uid()), i.user_id) || jsonb_build_object('status', i.status)
                                  order by i.created_at), '[]'::jsonb)
        from public.wanted_interests i where i.post_id = w.id
          and not private.is_blocked_between(i.user_id, (select auth.uid()))) end
    ) order by w.created_at desc), '[]'::jsonb) end
  from (select * from public.wanted_posts w
        where w.removed_at is null and w.expires_at > now()
          and (p_category is null or w.category = p_category)
          and not private.is_blocked_between(w.author_id, (select auth.uid()))
          and exists (select 1 from public.profiles pr where pr.id = w.author_id and pr.status = 'active')
        order by w.created_at desc limit 100) w;
$$;

-- "I'm interested" tells the poster.
create or replace function private.notify_wanted_interest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select p.author_id, 'wanted_interest', jsonb_build_object('post_id', new.post_id, 'user_id', new.user_id)
  from public.wanted_posts p where p.id = new.post_id;
  return null;
end;
$$;
drop trigger if exists wanted_interests_notify on public.wanted_interests;
create trigger wanted_interests_notify after insert on public.wanted_interests
  for each row execute function private.notify_wanted_interest();

-- The poster accepts (link + chat) or declines an interested person.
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
  select wi.* into i from public.wanted_interests wi
  join public.wanted_posts p on p.id = wi.post_id
  where wi.post_id = p_post and wi.user_id = p_user and wi.status = 'pending'
    and p.author_id = v_me and p.removed_at is null and p.expires_at > now()
  for update of wi;
  if i.post_id is null or not private.flag_enabled('wanted') then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if not coalesce(p_accept, false) or private.is_blocked_between(v_me, p_user) then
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
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.notify_checkin(), private.wanted_text_ok(text), private.notify_wanted_interest()
from public, anon, authenticated;
revoke execute on function public.linked_checkins(), public.list_wanted(text), public.decide_wanted_interest(uuid, uuid, boolean)
from public, anon;
grant execute on function public.linked_checkins(), public.list_wanted(text), public.decide_wanted_interest(uuid, uuid, boolean)
to authenticated;
