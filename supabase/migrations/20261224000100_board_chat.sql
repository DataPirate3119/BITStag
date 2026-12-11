-- BITStag Phase 11: board member chat (flag: board_chat, left OFF until the
-- admin turns it on in Admin > Features).
--
-- Two channels per board: General (members) and Coordinators. Text only, up
-- to 1000 characters, 10 messages a minute, plus the board's slow mode and
-- announcement-only switch. Coordinators delete messages, mute or remove
-- members; every moderation step is written to the audit log. Being in the
-- same chat creates no link and no DM access. Chat notifications are off per
-- board until the person turns them on for that board.

-- ---------------------------------------------------------------------------
-- Moderation goes through functions (so it is logged), not direct writes.
-- ---------------------------------------------------------------------------
revoke update on public.board_chat_messages from anon, authenticated;
drop policy if exists "board_chat: coordinators moderate" on public.board_chat_messages;

revoke insert, update, delete on public.board_mutes from anon, authenticated;
drop policy if exists "board_mutes: coordinators add" on public.board_mutes;
drop policy if exists "board_mutes: coordinators change" on public.board_mutes;
drop policy if exists "board_mutes: coordinators remove" on public.board_mutes;

-- Chat settings change only through set_board_chat_settings (logged).
revoke update on public.boards from anon, authenticated;
grant update (description, logo_path, short_name) on public.boards to authenticated;

-- Rate limits, serialised per author so parallel sends can't slip past.
create or replace function private.enforce_board_chat_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slow int := (select chat_slow_mode_seconds from public.boards where id = new.board_id);
begin
  perform pg_advisory_xact_lock(hashtextextended('board-chat:' || coalesce(new.author_id::text, ''), 0));
  new.body := btrim(new.body);
  new.created_at := clock_timestamp();
  new.deleted_at := null;
  new.deleted_by := null;
  if (select count(*) from public.board_chat_messages
      where author_id = new.author_id and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Slow down a little' using errcode = '23514', hint = 'chat_rate';
  end if;
  if coalesce(v_slow, 0) > 0 and not private.is_board_coordinator(new.board_id) and exists (
      select 1 from public.board_chat_messages
      where author_id = new.author_id and board_id = new.board_id and channel = new.channel
        and created_at > now() - make_interval(secs => v_slow)) then
    raise exception 'Slow mode is on in this channel' using errcode = '23514', hint = 'chat_slow';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Per-board chat notifications (off until turned on for that board)
-- ---------------------------------------------------------------------------
create table if not exists public.board_chat_prefs (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  notify boolean not null default false,
  primary key (board_id, user_id)
);
alter table public.board_chat_prefs enable row level security;
create policy "board_chat_prefs: owner reads" on public.board_chat_prefs
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.board_chat_prefs from anon, authenticated;

-- One alert per board and channel until it's read (at most one every 30 min).
create or replace function private.notify_board_chat()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  select name into v_name from public.boards where id = new.board_id;
  insert into public.notifications (user_id, kind, payload)
  select p.user_id, 'board_chat',
         jsonb_build_object('board_id', new.board_id, 'board_name', v_name, 'channel', new.channel)
  from public.board_chat_prefs p
  join public.board_members m on m.board_id = p.board_id and m.user_id = p.user_id
  where p.board_id = new.board_id and p.notify
    and p.user_id <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000'::uuid)
    and (new.channel = 'general' or m.role in ('founder', 'coordinator'))
    and not exists (select 1 from public.blocks b where b.blocker_id = p.user_id and b.blocked_id = new.author_id)
    and not exists (select 1 from public.notifications n
                    where n.user_id = p.user_id and n.kind = 'board_chat'
                      and n.payload ->> 'board_id' = new.board_id::text
                      and n.payload ->> 'channel' = new.channel
                      and (n.read_at is null or n.created_at > now() - interval '30 minutes'));
  return null;
end;
$$;
drop trigger if exists board_chat_notify on public.board_chat_messages;
create trigger board_chat_notify after insert on public.board_chat_messages
  for each row execute function private.notify_board_chat();

-- Leaving a board ends its chat alerts too.
create or replace function private.board_chat_prefs_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.board_chat_prefs where board_id = old.board_id and user_id = old.user_id;
  delete from public.board_mutes where board_id = old.board_id and user_id = old.user_id;
  return old;
end;
$$;
drop trigger if exists board_members_chat_cleanup on public.board_members;
create trigger board_members_chat_cleanup after delete on public.board_members
  for each row execute function private.board_chat_prefs_cleanup();

-- ---------------------------------------------------------------------------
-- Reading a channel
-- ---------------------------------------------------------------------------
create or replace function public.board_chat_load(p_board uuid, p_channel text, p_limit int default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  b public.boards;
begin
  if v_me is null or not private.viewer_ok() or not private.can_read_board_channel(p_board, p_channel) then
    return null;
  end if;
  select * into b from public.boards where id = p_board;
  return jsonb_build_object(
    'board', jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name, 'type', b.type),
    'channel', p_channel,
    'is_coordinator', private.is_board_coordinator(p_board),
    'can_post', private.can_post_board_channel(p_board, p_channel),
    'announcement_only', b.chat_announcement_only,
    'slow_mode', b.chat_slow_mode_seconds,
    'muted_until', (select m.muted_until from public.board_mutes m
                    where m.board_id = p_board and m.user_id = v_me and m.muted_until > now()),
    'notify', coalesce((select p.notify from public.board_chat_prefs p where p.board_id = p_board and p.user_id = v_me), false),
    -- Everyone in the channel sees each other's name and photo (told at join).
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name,
                                                             'role', m.role)), '[]'::jsonb)
                from public.board_members m join public.profiles p on p.id = m.user_id
                where m.board_id = p_board and p.status = 'active'
                  and (p_channel = 'general' or m.role in ('founder', 'coordinator'))),
    -- People you blocked: their messages are hidden from you. (Who blocked
    -- you is never revealed, so their messages still show.)
    'hidden', (select coalesce(jsonb_agg(bl.blocked_id), '[]'::jsonb) from public.blocks bl where bl.blocker_id = v_me),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'author_id', c.author_id, 'body', c.body,
                                                              'created_at', c.created_at) order by c.created_at), '[]'::jsonb)
                 from (select * from public.board_chat_messages c
                       where c.board_id = p_board and c.channel = p_channel and c.deleted_at is null
                         and not exists (select 1 from public.blocks bl where bl.blocker_id = v_me and bl.blocked_id = c.author_id)
                       order by c.created_at desc
                       limit least(greatest(coalesce(p_limit, 100), 1), 200)) c)
  );
end;
$$;

-- Boards whose chat you can open (for the board page and the chat list).
create or replace function public.my_board_chats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('board_chat')) then '[]'::jsonb else
    coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name, 'role', m.role,
                                          'last_at', (select max(c.created_at) from public.board_chat_messages c
                                                      where c.board_id = b.id and c.channel = 'general' and c.deleted_at is null))
                       order by b.name), '[]'::jsonb) end
  from public.board_members m join public.boards b on b.id = m.board_id and b.status = 'active'
  where m.user_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Moderation and settings
-- ---------------------------------------------------------------------------
-- Authors delete their own messages; coordinators hide anyone's (logged).
create or replace function public.delete_board_message(p_message uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c public.board_chat_messages;
  v_me uuid := (select auth.uid());
begin
  select * into c from public.board_chat_messages where id = p_message and deleted_at is null;
  if not found then
    return false;
  end if;
  if c.author_id = v_me then
    delete from public.board_chat_messages where id = p_message;
    return true;
  end if;
  if not private.is_board_coordinator(c.board_id) then
    return false;
  end if;
  update public.board_chat_messages set deleted_at = now(), deleted_by = v_me where id = p_message;
  perform private.audit('board_chat_message_deleted', 'board_chat_message', p_message::text, c.board_id,
                        jsonb_build_object('author', c.author_id, 'channel', c.channel));
  return true;
end;
$$;

-- Mute a member for 10 minutes to 30 days. Coordinators can't be muted.
create or replace function public.mute_board_member(p_board uuid, p_user uuid, p_minutes int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_board_coordinator(p_board) or p_minutes is null or p_minutes < 10 or p_minutes > 43200 then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if not exists (select 1 from public.board_members where board_id = p_board and user_id = p_user and role = 'member') then
    return jsonb_build_object('ok', false, 'error', 'is_coordinator');
  end if;
  insert into public.board_mutes (board_id, user_id, muted_by, muted_until)
  values (p_board, p_user, (select auth.uid()), now() + make_interval(mins => p_minutes))
  on conflict (board_id, user_id) do update set muted_by = excluded.muted_by, muted_until = excluded.muted_until;
  perform private.audit('board_member_muted', 'user', p_user::text, p_board, jsonb_build_object('minutes', p_minutes));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.unmute_board_member(p_board uuid, p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_board_coordinator(p_board) then
    return false;
  end if;
  delete from public.board_mutes where board_id = p_board and user_id = p_user;
  perform private.audit('board_member_unmuted', 'user', p_user::text, p_board);
  return true;
end;
$$;

-- Current mutes, for coordinators.
create or replace function public.board_mutes_list(p_board uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.is_board_coordinator(p_board) then null else
    coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'until', m.muted_until) order by m.muted_until), '[]'::jsonb) end
  from public.board_mutes m join public.profiles p on p.id = m.user_id
  where m.board_id = p_board and m.muted_until > now();
$$;

create or replace function public.set_board_chat_settings(p_board uuid, p_slow_seconds int, p_announcement_only boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_board_coordinator(p_board) or not private.board_is_live(p_board)
     or p_slow_seconds is null or p_slow_seconds < 0 or p_slow_seconds > 3600 or p_announcement_only is null then
    return false;
  end if;
  update public.boards set chat_slow_mode_seconds = p_slow_seconds, chat_announcement_only = p_announcement_only
  where id = p_board;
  perform private.audit('board_chat_settings', 'board', p_board::text, p_board,
                        jsonb_build_object('slow_mode', p_slow_seconds, 'announcement_only', p_announcement_only));
  return true;
end;
$$;

-- Turn chat alerts for one board on or off. Turning one on also turns on
-- the "board chat" switch in notification settings, which stays the master
-- switch for all boards.
create or replace function public.set_board_chat_notify(p_board uuid, p_on boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null or not private.is_board_member(p_board) or p_on is null then
    return false;
  end if;
  insert into public.board_chat_prefs (board_id, user_id, notify) values (p_board, v_me, p_on)
  on conflict (board_id, user_id) do update set notify = excluded.notify;
  if p_on then
    update public.notification_settings set board_chat = true where user_id = v_me;
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.notify_board_chat(), private.board_chat_prefs_cleanup()
from public, anon, authenticated;
revoke execute on function
  public.board_chat_load(uuid, text, int), public.my_board_chats(), public.delete_board_message(uuid),
  public.mute_board_member(uuid, uuid, int), public.unmute_board_member(uuid, uuid), public.board_mutes_list(uuid),
  public.set_board_chat_settings(uuid, int, boolean), public.set_board_chat_notify(uuid, boolean)
from public, anon;
grant execute on function
  public.board_chat_load(uuid, text, int), public.my_board_chats(), public.delete_board_message(uuid),
  public.mute_board_member(uuid, uuid, int), public.unmute_board_member(uuid, uuid), public.board_mutes_list(uuid),
  public.set_board_chat_settings(uuid, int, boolean), public.set_board_chat_notify(uuid, boolean)
to authenticated;
