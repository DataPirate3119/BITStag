-- BITStag Phase 10: board events with RSVP, and pinned links.
--
-- Events: coordinators create them (10 a board a week); followers and
-- members RSVP going, maybe or not going; coordinators see who; everyone
-- else sees counts. A reminder goes out an hour before to going and maybe
-- RSVPs; editing or cancelling an event tells them too. Pinned links: up to
-- 10 https links a board.

update public.feature_flags set enabled = true where key = 'board_events';

-- ---------------------------------------------------------------------------
-- Events: what coordinators may change, and sane times
-- ---------------------------------------------------------------------------
-- created_at, created_by, board_id and reminder_sent_at are set by the
-- database only (created_at drives the weekly limit).
revoke update on public.board_events from anon, authenticated;
grant update (title, description, starts_at, ends_at, place_id, place_text, capacity, cancelled_at)
  on public.board_events to authenticated;

create or replace function private.prepare_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.title := btrim(new.title);
  new.description := nullif(btrim(coalesce(new.description, '')), '');
  new.place_text := nullif(btrim(coalesce(new.place_text, '')), '');
  if new.place_id is not null then
    new.place_text := null;
  end if;
  if new.ends_at - new.starts_at > interval '14 days' then
    raise exception 'An event can last up to 14 days' using errcode = '23514', hint = 'event_too_long';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp();
    new.reminder_sent_at := null;
    new.cancelled_at := null;
    if new.starts_at < now() - interval '5 minutes' then
      raise exception 'The event must start in the future' using errcode = '23514', hint = 'event_in_past';
    end if;
  else
    if old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at then
      raise exception 'A cancelled event stays cancelled' using errcode = '23514', hint = 'event_cancelled';
    end if;
    if new.cancelled_at is not null and old.cancelled_at is null then
      new.cancelled_at := now();
    end if;
    if new.starts_at is distinct from old.starts_at then
      if new.starts_at < now() - interval '5 minutes' and old.starts_at >= now() - interval '5 minutes' then
        raise exception 'The event must start in the future' using errcode = '23514', hint = 'event_in_past';
      end if;
      new.reminder_sent_at := null;   -- remind again for the new time
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists board_events_prepare on public.board_events;
create trigger board_events_prepare before insert or update on public.board_events
  for each row execute function private.prepare_event();

-- Max 10 events per board per week, one insert per board at a time.
create or replace function private.enforce_event_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('event:' || new.board_id::text, 0));
  if (select count(*) from public.board_events
      where board_id = new.board_id and created_at > now() - interval '7 days') >= 10 then
    raise exception 'This board has already created 10 events this week' using errcode = '23514', hint = 'event_weekly_limit';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- RSVPs: capacity applies to "going"
-- ---------------------------------------------------------------------------
create or replace function private.check_event_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cap int;
begin
  if new.status <> 'going' or (tg_op = 'UPDATE' and old.status = 'going') then
    new.updated_at := now();
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rsvp:' || new.event_id::text, 0));
  select capacity into v_cap from public.board_events where id = new.event_id;
  if v_cap is not null
     and (select count(*) from public.event_rsvps where event_id = new.event_id and status = 'going' and user_id <> new.user_id) >= v_cap then
    raise exception 'This event is full' using errcode = '23514', hint = 'event_full';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists event_rsvps_capacity on public.event_rsvps;
create trigger event_rsvps_capacity before insert or update on public.event_rsvps
  for each row execute function private.check_event_capacity();
revoke update on public.event_rsvps from anon, authenticated;
grant update (status) on public.event_rsvps to authenticated;

-- ---------------------------------------------------------------------------
-- Telling RSVPs about changes, and the one-hour reminder
-- ---------------------------------------------------------------------------
create or replace function private.event_payload(e public.board_events)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('board_id', e.board_id, 'board_name', b.name, 'event_id', e.id,
                            'title', e.title, 'starts_at', e.starts_at)
  from public.boards b where b.id = e.board_id;
$$;

create or replace function private.notify_event_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if new.cancelled_at is not null and old.cancelled_at is null then
    v_kind := 'event_cancelled';
  elsif new.cancelled_at is null and new.ends_at > now()
        and (new.title, new.starts_at, new.ends_at, new.place_id, new.place_text)
            is distinct from (old.title, old.starts_at, old.ends_at, old.place_id, old.place_text) then
    v_kind := 'event_updated';
  else
    return null;
  end if;
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, v_kind, private.event_payload(new)
  from public.event_rsvps r
  where r.event_id = new.id and r.status in ('going', 'maybe')
    and r.user_id is distinct from (select auth.uid());
  return null;
end;
$$;
drop trigger if exists board_events_notify on public.board_events;
create trigger board_events_notify after update on public.board_events
  for each row execute function private.notify_event_change();

create or replace function private.send_event_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int := 0;
  e public.board_events;
begin
  if not private.flag_enabled('board_events') then
    return 0;
  end if;
  for e in
    select * from public.board_events ev
    where ev.cancelled_at is null and ev.reminder_sent_at is null
      and ev.starts_at > now() and ev.starts_at <= now() + interval '65 minutes'
      and private.board_is_live(ev.board_id)
    for update skip locked
  loop
    insert into public.notifications (user_id, kind, payload)
    select r.user_id, 'event_reminder', private.event_payload(e)
    from public.event_rsvps r
    where r.event_id = e.id and r.status in ('going', 'maybe');
    update public.board_events set reminder_sent_at = now() where id = e.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-event-reminders', '*/5 * * * *', 'select private.send_event_reminders()');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading events
-- ---------------------------------------------------------------------------
create or replace function private.events_visible(p_board uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.viewer_ok()
     and ((private.flag_enabled('board_events') and private.board_is_live(p_board))
          or private.is_board_coordinator(p_board) or private.is_staff());
$$;

create or replace function private.event_json(e public.board_events)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'board_id', e.board_id, 'title', e.title, 'description', e.description,
    'starts_at', e.starts_at, 'ends_at', e.ends_at,
    'place', coalesce((select p.name from public.campus_places p where p.id = e.place_id), e.place_text),
    'place_id', e.place_id, 'place_text', e.place_text,
    'capacity', e.capacity, 'cancelled', e.cancelled_at is not null, 'ended', e.ends_at <= now(),
    'going', (select count(*) from public.event_rsvps r where r.event_id = e.id and r.status = 'going'),
    'maybe', (select count(*) from public.event_rsvps r where r.event_id = e.id and r.status = 'maybe'),
    'my_rsvp', (select r.status from public.event_rsvps r where r.event_id = e.id and r.user_id = (select auth.uid()))
  );
$$;

-- A board's events: upcoming (soonest first) or past (latest first).
create or replace function public.board_events_list(p_board uuid, p_past boolean default false, p_limit int default 20)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.events_visible(p_board) then '[]'::jsonb else
    coalesce(jsonb_agg(private.event_json(e) order by
               case when p_past then null else e.starts_at end asc,
               case when p_past then e.starts_at end desc), '[]'::jsonb) end
  from (select * from public.board_events ev
        where ev.board_id = p_board
          and (case when coalesce(p_past, false) then ev.ends_at <= now() else ev.ends_at > now() end)
        order by case when p_past then null else ev.starts_at end asc,
                 case when p_past then ev.starts_at end desc
        limit least(greatest(coalesce(p_limit, 20), 1), 50)) e;
$$;

create or replace function public.get_event(p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.board_events;
  v_coord boolean;
begin
  select * into e from public.board_events where id = p_event;
  if not found or not private.events_visible(e.board_id) then
    return null;
  end if;
  v_coord := private.is_board_coordinator(e.board_id);
  return private.event_json(e) || jsonb_build_object(
    'board', (select jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name, 'type', b.type)
              from public.boards b where b.id = e.board_id),
    'can_rsvp', private.can_rsvp(e.id),
    'is_coordinator', v_coord,
    'attendees', case when v_coord or private.is_staff() then (
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'photo_path', p.photo_path,
                                                   'status', r.status)
                                order by case r.status when 'going' then 0 when 'maybe' then 1 else 2 end, p.display_name),
                      '[]'::jsonb)
      from public.event_rsvps r join public.profiles p on p.id = r.user_id
      where r.event_id = e.id) end
  );
end;
$$;

-- Upcoming events from boards you follow or belong to (next 30 days).
create or replace function public.home_events(p_limit int default 5)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('board_events')) then '[]'::jsonb
  else coalesce(jsonb_agg(private.event_json(e) || jsonb_build_object(
         'board', jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name))
       order by e.starts_at), '[]'::jsonb) end
  from (
    select ev.* from public.board_events ev
    where ev.cancelled_at is null and ev.ends_at > now() and ev.starts_at < now() + interval '30 days'
      and ev.board_id in (select board_id from public.board_followers where user_id = (select auth.uid())
                          union select board_id from public.board_members where user_id = (select auth.uid()))
    order by ev.starts_at
    limit least(greatest(coalesce(p_limit, 5), 1), 20)
  ) e
  join public.boards b on b.id = e.board_id and b.status = 'active';
$$;

-- ---------------------------------------------------------------------------
-- Pinned links: coordinators change title, URL and order only; the cap holds
-- under parallel inserts.
-- ---------------------------------------------------------------------------
revoke update on public.pinned_links from anon, authenticated;
grant update (title, url, position) on public.pinned_links to authenticated;

create or replace function private.enforce_pinned_link_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('pins:' || new.board_id::text, 0));
  if (select count(*) from public.pinned_links where board_id = new.board_id) >= 10 then
    raise exception 'A board can pin up to 10 links' using errcode = '23514', hint = 'pinned_link_limit';
  end if;
  new.title := btrim(new.title);
  new.created_at := clock_timestamp();
  return new;
end;
$$;

-- Pinned links are shown only while the boards feature is on.
drop policy if exists "pinned_links: signed-in users read" on public.pinned_links;
create policy "pinned_links: signed-in users read" on public.pinned_links
  for select to authenticated
  using (((select private.flag_enabled('boards')) and (select private.board_is_live(board_id)))
         or (select private.is_board_coordinator(board_id))
         or (select private.is_staff()));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.prepare_event(), private.check_event_capacity(), private.event_payload(public.board_events),
  private.notify_event_change(), private.send_event_reminders(), private.events_visible(uuid),
  private.event_json(public.board_events)
from public, anon, authenticated;

revoke execute on function
  public.board_events_list(uuid, boolean, int), public.get_event(uuid), public.home_events(int)
from public, anon;
grant execute on function
  public.board_events_list(uuid, boolean, int), public.get_event(uuid), public.home_events(int)
to authenticated;
