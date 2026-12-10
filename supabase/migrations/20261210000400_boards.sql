-- BITStag Phase 0: BITSboards (clubs and departments).
-- Secret keys and join codes live in "private". Claim, join, rotate and role
-- functions come in Phases 9 to 11; this migration sets tables and RLS.

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  campus text not null default 'pilani' references public.campuses (id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  short_name text check (char_length(short_name) <= 30),
  type public.board_type not null,
  group_label text check (char_length(group_label) <= 40),
  description text check (char_length(description) <= 500),
  logo_path text check (char_length(logo_path) <= 300),
  status public.board_status not null default 'unclaimed',
  chat_slow_mode_seconds int not null default 0 check (chat_slow_mode_seconds between 0 and 3600),
  chat_announcement_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index boards_name_per_campus on public.boards (campus, lower(name));
alter table public.boards enable row level security;
create trigger boards_updated_at before update on public.boards
  for each row execute function private.set_updated_at();

-- Secret key: 16 chars from the unambiguous alphabet, shown once, only the
-- SHA-256 hash is stored (the key has ~80 bits of entropy, so a fast hash is fine).
create table private.board_keys (
  board_id uuid primary key references public.boards (id) on delete cascade,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  failures_total int not null default 0,
  disabled_at timestamptz,
  revoked_at timestamptz
);
alter table private.board_keys enable row level security;

create table private.board_join_codes (
  board_id uuid primary key references public.boards (id) on delete cascade,
  code text not null check (code ~ '^[A-HJKMNP-Z2-9]{8}$'),
  enabled boolean not null default true,
  rotated_at timestamptz not null default now()
);
alter table private.board_join_codes enable row level security;

create or replace function private.hash_board_key(p_key text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(upper(btrim(p_key)), 'UTF8'), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Membership, bans, mutes, followers
-- ---------------------------------------------------------------------------
create table public.board_members (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.board_member_role not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
create unique index board_one_founder on public.board_members (board_id) where role = 'founder';
create index board_members_user on public.board_members (user_id);
alter table public.board_members enable row level security;

create table public.board_bans (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  banned_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
alter table public.board_bans enable row level security;

create table public.board_mutes (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  muted_by uuid references public.profiles (id) on delete set null,
  muted_until timestamptz not null,
  primary key (board_id, user_id)
);
alter table public.board_mutes enable row level security;

create table public.board_followers (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
create index board_followers_user on public.board_followers (user_id);
alter table public.board_followers enable row level security;

-- Clubs and departments shown on a profile. Joining a board adds a
-- 'membership' row (Phase 9); a student can also list a club by hand.
create table public.profile_affiliations (
  user_id uuid not null references public.profiles (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'membership')),
  created_at timestamptz not null default now(),
  primary key (user_id, board_id)
);
create index profile_affiliations_board on public.profile_affiliations (board_id);
alter table public.profile_affiliations enable row level security;

-- ---------------------------------------------------------------------------
-- Board role helpers (security definer, so they do not recurse through RLS).
-- ---------------------------------------------------------------------------
create or replace function private.board_role(p_board uuid)
returns public.board_member_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.board_members m
  where m.board_id = p_board and m.user_id = (select auth.uid())
    and not exists (select 1 from public.board_bans b where b.board_id = p_board and b.user_id = m.user_id);
$$;

create or replace function private.is_board_member(p_board uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.board_role(p_board) is not null $$;

create or replace function private.is_board_coordinator(p_board uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select coalesce(private.board_role(p_board) in ('coordinator', 'founder'), false) $$;

create or replace function private.follows_board(p_board uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.board_followers f
                 where f.board_id = p_board and f.user_id = (select auth.uid()));
$$;

create or replace function private.board_is_live(p_board uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.boards b where b.id = p_board and b.status = 'active');
$$;

grant execute on function
  private.board_role(uuid), private.is_board_member(uuid), private.is_board_coordinator(uuid),
  private.follows_board(uuid), private.board_is_live(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Board policies
-- ---------------------------------------------------------------------------
create policy "boards: signed-in users read live boards" on public.boards
  for select to authenticated
  using (status in ('unclaimed', 'active')
         or (select private.is_board_coordinator(id))
         or (select private.is_admin()));
create policy "boards: admin creates slots" on public.boards
  for insert to authenticated with check ((select private.is_admin()));
create policy "boards: coordinators edit" on public.boards
  for update to authenticated
  using ((select private.is_board_coordinator(id)))
  with check ((select private.is_board_coordinator(id)));
-- Status (suspend, delete) changes only through admin functions.
revoke update, delete on public.boards from anon, authenticated;
grant update (description, logo_path, short_name, chat_slow_mode_seconds, chat_announcement_only)
  on public.boards to authenticated;

create policy "board_members: self, fellow members and staff read" on public.board_members
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.is_board_member(board_id))
         or (select private.is_staff()));
create policy "board_members: leave (not the founder)" on public.board_members
  for delete to authenticated
  using (user_id = (select auth.uid()) and role <> 'founder');
create policy "board_members: coordinators remove members" on public.board_members
  for delete to authenticated
  using (role = 'member' and (select private.is_board_coordinator(board_id)));
revoke insert, update on public.board_members from anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['board_bans', 'board_mutes'] loop
    execute format('create policy "%1$s: coordinators and staff read" on public.%1$I for select to authenticated using ((select private.is_board_coordinator(board_id)) or (select private.is_staff()))', t);
    execute format('create policy "%1$s: coordinators add" on public.%1$I for insert to authenticated with check ((select private.is_board_coordinator(board_id)))', t);
    execute format('create policy "%1$s: coordinators remove" on public.%1$I for delete to authenticated using ((select private.is_board_coordinator(board_id)))', t);
  end loop;
end;
$$;
create policy "board_mutes: coordinators change" on public.board_mutes
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
-- A muted user can see their own mute.
create policy "board_mutes: muted user reads own" on public.board_mutes
  for select to authenticated using (user_id = (select auth.uid()));

-- Following is private: only the follower sees their own rows. Counts come
-- from a function (Phase 9).
create policy "board_followers: owner reads" on public.board_followers
  for select to authenticated using (user_id = (select auth.uid()));
create policy "board_followers: follow live boards" on public.board_followers
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.board_is_live(board_id)));
create policy "board_followers: unfollow" on public.board_followers
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "profile_affiliations: owner reads" on public.profile_affiliations
  for select to authenticated using (user_id = (select auth.uid()));
create policy "profile_affiliations: owner adds by hand" on public.profile_affiliations
  for insert to authenticated with check (user_id = (select auth.uid()) and source = 'manual');
create policy "profile_affiliations: owner removes hand-added" on public.profile_affiliations
  for delete to authenticated using (user_id = (select auth.uid()) and source = 'manual');
revoke update on public.profile_affiliations from anon, authenticated;

-- Coordinators read their board's slice of the audit log.
create policy "audit_log: coordinators read own board" on public.audit_log
  for select to authenticated
  using (board_id is not null and (select private.is_board_coordinator(board_id)));

-- ---------------------------------------------------------------------------
-- Verified roles
-- ---------------------------------------------------------------------------
create table public.board_roles (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 40),
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  confirmed_until date,
  unique (board_id, user_id, title)
);
alter table public.board_roles enable row level security;
-- Public badges are served by a function that respects the holder's
-- club/department visibility (Phase 9).
create policy "board_roles: holder, coordinators and staff read" on public.board_roles
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.is_board_coordinator(board_id))
         or (select private.is_staff()));
create policy "board_roles: coordinators grant" on public.board_roles
  for insert to authenticated
  with check ((select private.is_board_coordinator(board_id)) and granted_by = (select auth.uid()));
create policy "board_roles: holder or coordinators remove" on public.board_roles
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_board_coordinator(board_id)));
revoke update on public.board_roles from anon, authenticated;

create table public.board_role_requests (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 40),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz
);
create unique index board_role_requests_pending on public.board_role_requests (board_id, user_id) where status = 'pending';
alter table public.board_role_requests enable row level security;
create policy "board_role_requests: requester or coordinators read" on public.board_role_requests
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_board_coordinator(board_id)));
create policy "board_role_requests: members request" on public.board_role_requests
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending'
              and decided_by is null and (select private.is_board_member(board_id)));
create policy "board_role_requests: coordinators decide" on public.board_role_requests
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
create policy "board_role_requests: requester withdraws" on public.board_role_requests
  for delete to authenticated using (user_id = (select auth.uid()) and status = 'pending');

-- ---------------------------------------------------------------------------
-- Announcements: followers (and members) of a live board only.
-- ---------------------------------------------------------------------------
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  body text not null check (char_length(body) between 1 and 1000),
  image_path text check (char_length(image_path) <= 300),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index announcements_board_time on public.announcements (board_id, created_at desc);
alter table public.announcements enable row level security;
create policy "announcements: followers and members read" on public.announcements
  for select to authenticated
  using (
    (removed_at is null and (select private.flag_enabled('boards'))
     and (select private.board_is_live(board_id))
     and ((select private.follows_board(board_id)) or (select private.is_board_member(board_id))))
    or (select private.is_board_coordinator(board_id))
    or (select private.is_staff())
  );
create policy "announcements: coordinators post" on public.announcements
  for insert to authenticated
  with check (author_id = (select auth.uid()) and removed_at is null
              and (select private.flag_enabled('boards'))
              and (select private.board_is_live(board_id))
              and (select private.is_board_coordinator(board_id)));
create policy "announcements: coordinators edit" on public.announcements
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
create policy "announcements: coordinators delete" on public.announcements
  for delete to authenticated using ((select private.is_board_coordinator(board_id)));

-- Max 2 announcements per board per day.
create or replace function private.enforce_announcement_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.announcements
      where board_id = new.board_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'This board has already posted 2 announcements today' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger announcements_limit before insert on public.announcements
  for each row execute function private.enforce_announcement_limit();

-- ---------------------------------------------------------------------------
-- Events and RSVPs (flag: board_events)
-- ---------------------------------------------------------------------------
create table public.board_events (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  description text check (char_length(description) <= 500),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  place_id text references public.campus_places (id),
  place_text text check (char_length(place_text) <= 100),
  capacity int check (capacity > 0),
  cancelled_at timestamptz,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index board_events_board_start on public.board_events (board_id, starts_at);
create index board_events_start on public.board_events (starts_at);
alter table public.board_events enable row level security;
create trigger board_events_updated_at before update on public.board_events
  for each row execute function private.set_updated_at();

create or replace function private.enforce_event_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.board_events
      where board_id = new.board_id and created_at > now() - interval '7 days') >= 10 then
    raise exception 'This board has already created 10 events this week' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger board_events_limit before insert on public.board_events
  for each row execute function private.enforce_event_limit();

create policy "board_events: signed-in users read" on public.board_events
  for select to authenticated
  using (((select private.flag_enabled('board_events')) and (select private.board_is_live(board_id)))
         or (select private.is_board_coordinator(board_id))
         or (select private.is_staff()));
create policy "board_events: coordinators create" on public.board_events
  for insert to authenticated
  with check (created_by = (select auth.uid())
              and (select private.flag_enabled('board_events'))
              and (select private.board_is_live(board_id))
              and (select private.is_board_coordinator(board_id)));
create policy "board_events: coordinators edit" on public.board_events
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
create policy "board_events: coordinators delete" on public.board_events
  for delete to authenticated using ((select private.is_board_coordinator(board_id)));

create table public.event_rsvps (
  event_id uuid not null references public.board_events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('going', 'maybe', 'not_going')),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index event_rsvps_user on public.event_rsvps (user_id);
alter table public.event_rsvps enable row level security;

create or replace function private.event_board(p_event uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select board_id from public.board_events where id = p_event $$;

create or replace function private.can_rsvp(p_event uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.flag_enabled('board_events')
     and exists (
       select 1 from public.board_events e
       where e.id = p_event and e.cancelled_at is null and e.ends_at > now()
         and private.board_is_live(e.board_id)
         and (private.follows_board(e.board_id) or private.is_board_member(e.board_id))
     );
$$;
grant execute on function private.event_board(uuid), private.can_rsvp(uuid) to authenticated, service_role;

-- Coordinators see the attendee list; everyone else sees counts (function).
create policy "event_rsvps: own or coordinators read" on public.event_rsvps
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select private.is_board_coordinator(private.event_board(event_id))));
create policy "event_rsvps: followers and members respond" on public.event_rsvps
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.can_rsvp(event_id)));
create policy "event_rsvps: change own" on public.event_rsvps
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.can_rsvp(event_id)));
create policy "event_rsvps: withdraw own" on public.event_rsvps
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Pinned links: https only, max 10 per board.
-- ---------------------------------------------------------------------------
create table public.pinned_links (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  url text not null check (
    char_length(url) <= 2000
    and url ~ '^https://[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
  ),
  position smallint not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index pinned_links_board on public.pinned_links (board_id, position);
alter table public.pinned_links enable row level security;

create or replace function private.enforce_pinned_link_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.pinned_links where board_id = new.board_id) >= 10 then
    raise exception 'A board can pin up to 10 links' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger pinned_links_limit before insert on public.pinned_links
  for each row execute function private.enforce_pinned_link_limit();

create policy "pinned_links: signed-in users read" on public.pinned_links
  for select to authenticated
  using ((select private.board_is_live(board_id)) or (select private.is_board_coordinator(board_id))
         or (select private.is_staff()));
create policy "pinned_links: coordinators add" on public.pinned_links
  for insert to authenticated
  with check (created_by = (select auth.uid()) and (select private.is_board_coordinator(board_id)));
create policy "pinned_links: coordinators edit" on public.pinned_links
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
create policy "pinned_links: coordinators remove" on public.pinned_links
  for delete to authenticated using ((select private.is_board_coordinator(board_id)));

-- ---------------------------------------------------------------------------
-- Board member chat (flag: board_chat). Two channels per board.
-- ---------------------------------------------------------------------------
create table public.board_chat_messages (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  channel text not null check (channel in ('general', 'coordinators')),
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null
);
create index board_chat_channel_time on public.board_chat_messages (board_id, channel, created_at);
create index board_chat_retention on public.board_chat_messages (created_at);
alter table public.board_chat_messages enable row level security;

create or replace function private.can_read_board_channel(p_board uuid, p_channel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.flag_enabled('board_chat')
     and private.board_is_live(p_board)
     and case p_channel
           when 'general' then private.is_board_member(p_board)
           when 'coordinators' then private.is_board_coordinator(p_board)
           else false
         end;
$$;

create or replace function private.can_post_board_channel(p_board uuid, p_channel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_read_board_channel(p_board, p_channel)
     and not exists (select 1 from public.board_mutes m
                     where m.board_id = p_board and m.user_id = (select auth.uid()) and m.muted_until > now())
     and (p_channel <> 'general'
          or private.is_board_coordinator(p_board)
          or not (select b.chat_announcement_only from public.boards b where b.id = p_board));
$$;
grant execute on function private.can_read_board_channel(uuid, text), private.can_post_board_channel(uuid, text)
  to authenticated, service_role;

-- Max 10 messages per minute per user, plus the board's slow mode.
create or replace function private.enforce_board_chat_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slow int := (select chat_slow_mode_seconds from public.boards where id = new.board_id);
begin
  if (select count(*) from public.board_chat_messages
      where author_id = new.author_id and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Slow down a little' using errcode = '23514';
  end if;
  if v_slow > 0 and not private.is_board_coordinator(new.board_id) and exists (
      select 1 from public.board_chat_messages
      where author_id = new.author_id and board_id = new.board_id and channel = new.channel
        and created_at > now() - make_interval(secs => v_slow)) then
    raise exception 'Slow mode is on in this channel' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger board_chat_rate before insert on public.board_chat_messages
  for each row execute function private.enforce_board_chat_rate();

create policy "board_chat: channel members read" on public.board_chat_messages
  for select to authenticated
  using ((deleted_at is null and (select private.can_read_board_channel(board_id, channel)))
         or (select private.is_staff()));
create policy "board_chat: channel members post" on public.board_chat_messages
  for insert to authenticated
  with check (author_id = (select auth.uid()) and deleted_at is null
              and (select private.can_post_board_channel(board_id, channel)));
-- Coordinators moderate by soft-deleting (logged by the moderation function).
create policy "board_chat: coordinators moderate" on public.board_chat_messages
  for update to authenticated
  using ((select private.is_board_coordinator(board_id)))
  with check ((select private.is_board_coordinator(board_id)));
create policy "board_chat: authors delete own" on public.board_chat_messages
  for delete to authenticated using (author_id = (select auth.uid()));
revoke update on public.board_chat_messages from anon, authenticated;
grant update (deleted_at, deleted_by) on public.board_chat_messages to authenticated;
