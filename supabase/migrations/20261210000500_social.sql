-- BITStag Phase 0: 1:1 chat, posts, introduction requests, check-ins, Wanted,
-- notifications, fest mode, and the post-pilot badges and recap tables.

-- ---------------------------------------------------------------------------
-- 1:1 chat between linked users. The pair is stored sorted. Reading and
-- writing need a live link, so unlinking closes the chat at once.
-- ---------------------------------------------------------------------------
create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (user_a < user_b),
  check (sender_id in (user_a, user_b))
);
create index direct_messages_pair_time on public.direct_messages (user_a, user_b, created_at);
create index direct_messages_sender_time on public.direct_messages (sender_id, created_at);
alter table public.direct_messages enable row level security;

create policy "direct_messages: linked participants read" on public.direct_messages
  for select to authenticated
  using ((select auth.uid()) in (user_a, user_b) and (select private.are_linked(user_a, user_b)));
create policy "direct_messages: linked participants send" on public.direct_messages
  for insert to authenticated
  with check (sender_id = (select auth.uid())
              and read_at is null
              and (select private.are_linked(user_a, user_b))
              and not (select private.is_blocked_between(user_a, user_b)));
create policy "direct_messages: recipient marks read" on public.direct_messages
  for update to authenticated
  using ((select auth.uid()) in (user_a, user_b) and sender_id <> (select auth.uid())
         and (select private.are_linked(user_a, user_b)))
  with check ((select auth.uid()) in (user_a, user_b) and sender_id <> (select auth.uid()));
revoke update, delete on public.direct_messages from anon, authenticated;
grant update (read_at) on public.direct_messages to authenticated;

create or replace function private.enforce_dm_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.direct_messages
      where sender_id = new.sender_id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Slow down a little' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger direct_messages_rate before insert on public.direct_messages
  for each row execute function private.enforce_dm_rate();

-- ---------------------------------------------------------------------------
-- Posts (image + caption), each with its own visibility.
-- ---------------------------------------------------------------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  image_path text not null check (char_length(image_path) <= 300),
  caption text check (char_length(caption) <= 500),
  visibility public.visibility not null default 'public',
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index posts_author_time on public.posts (author_id, created_at desc);
alter table public.posts enable row level security;

create policy "posts: visible to the right people" on public.posts
  for select to authenticated
  using (
    author_id = (select auth.uid())
    or (select private.is_staff())
    or (removed_at is null
        and not (select private.is_blocked_between(author_id, (select auth.uid())))
        and (visibility = 'public' or (select private.are_linked(author_id, (select auth.uid())))))
  );
create policy "posts: author creates" on public.posts
  for insert to authenticated with check (author_id = (select auth.uid()) and removed_at is null);
create policy "posts: author edits" on public.posts
  for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "posts: author deletes" on public.posts
  for delete to authenticated using (author_id = (select auth.uid()));
revoke update on public.posts from anon, authenticated;
grant update (caption, visibility) on public.posts to authenticated;

-- ---------------------------------------------------------------------------
-- Introduction requests (flag: intro_requests). Created and advanced only by
-- server functions (Phase 12). The requester never sees which hop declined.
-- ---------------------------------------------------------------------------
create table public.intro_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 280),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'not_accepted', 'expired', 'cancelled')),
  reached_target_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  decided_at timestamptz,
  check (requester_id <> target_id)
);
create unique index intro_requests_one_pending on public.intro_requests (requester_id, target_id) where status = 'pending';
create index intro_requests_requester_time on public.intro_requests (requester_id, created_at);
create index intro_requests_expiry on public.intro_requests (expires_at) where status = 'pending';
alter table public.intro_requests enable row level security;

create table public.intro_hops (
  request_id uuid not null references public.intro_requests (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  intermediary_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'pending', 'passed', 'declined')),
  decided_at timestamptz,
  primary key (request_id, position)
);
create index intro_hops_intermediary on public.intro_hops (intermediary_id, status);
alter table public.intro_hops enable row level security;

create or replace function private.is_intro_intermediary(p_request uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.intro_hops h
                 where h.request_id = p_request and h.intermediary_id = (select auth.uid())
                   and h.status <> 'waiting');
$$;
grant execute on function private.is_intro_intermediary(uuid) to authenticated, service_role;

create policy "intro_requests: requester, target and intermediaries read" on public.intro_requests
  for select to authenticated
  using (requester_id = (select auth.uid())
         or (target_id = (select auth.uid()) and reached_target_at is not null)
         or (select private.is_intro_intermediary(id))
         or (select private.is_staff()));
create policy "intro_hops: intermediary reads own hop" on public.intro_hops
  for select to authenticated
  using ((intermediary_id = (select auth.uid()) and status <> 'waiting') or (select private.is_staff()));
revoke insert, update, delete on public.intro_requests, public.intro_hops from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Check-in status (flag: checkin_status). Linked people only, 2 hours, one at
-- a time (user_id is the key), no history kept.
-- ---------------------------------------------------------------------------
create table public.checkins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  place_id text not null references public.campus_places (id),
  open_to_meet boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);
create index checkins_expiry on public.checkins (expires_at);
alter table public.checkins enable row level security;

create or replace function private.stamp_checkin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.expires_at := now() + interval '2 hours';
  return new;
end;
$$;
create trigger checkins_stamp before insert or update on public.checkins
  for each row execute function private.stamp_checkin();

create policy "checkins: owner or linked people read live check-ins" on public.checkins
  for select to authenticated
  using (user_id = (select auth.uid())
         or ((select private.flag_enabled('checkin_status'))
             and expires_at > now()
             and (select private.are_linked(user_id, (select auth.uid())))
             and not (select private.is_blocked_between(user_id, (select auth.uid())))));
create policy "checkins: owner checks in" on public.checkins
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.flag_enabled('checkin_status')));
create policy "checkins: owner updates" on public.checkins
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (select private.flag_enabled('checkin_status')));
create policy "checkins: owner clears" on public.checkins
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Wanted posts (flag: wanted). 2 or 24 hours, then deleted by a scheduled job.
-- ---------------------------------------------------------------------------
create table public.wanted_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id) on delete cascade,
  campus text not null default 'pilani' references public.campuses (id),
  category text not null check (category in ('sports', 'study', 'project', 'event', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 140),
  duration_hours smallint not null check (duration_hours in (2, 24)),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  removed_at timestamptz
);
create index wanted_posts_live on public.wanted_posts (campus, expires_at);
create index wanted_posts_author_time on public.wanted_posts (author_id, created_at);
alter table public.wanted_posts enable row level security;

create or replace function private.prepare_wanted_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  new.expires_at := now() + make_interval(hours => new.duration_hours);
  if (select count(*) from public.wanted_posts
      where author_id = new.author_id and expires_at > now() and removed_at is null) >= 2 then
    raise exception 'You can have 2 active Wanted posts at a time' using errcode = '23514';
  end if;
  if (select count(*) from public.wanted_posts
      where author_id = new.author_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You can post 5 Wanted posts a day' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger wanted_posts_prepare before insert on public.wanted_posts
  for each row execute function private.prepare_wanted_post();

create policy "wanted_posts: live posts readable" on public.wanted_posts
  for select to authenticated
  using (author_id = (select auth.uid())
         or (select private.is_staff())
         or ((select private.flag_enabled('wanted'))
             and removed_at is null and expires_at > now()
             and not (select private.is_blocked_between(author_id, (select auth.uid())))));
create policy "wanted_posts: author posts" on public.wanted_posts
  for insert to authenticated
  with check (author_id = (select auth.uid()) and removed_at is null and (select private.flag_enabled('wanted')));
create policy "wanted_posts: author deletes" on public.wanted_posts
  for delete to authenticated using (author_id = (select auth.uid()));
revoke update on public.wanted_posts from anon, authenticated;

create table public.wanted_interests (
  post_id uuid not null references public.wanted_posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.wanted_interests enable row level security;

create or replace function private.wanted_author(p_post uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select author_id from public.wanted_posts where id = p_post $$;
grant execute on function private.wanted_author(uuid) to authenticated, service_role;

create policy "wanted_interests: interested user or poster reads" on public.wanted_interests
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.wanted_author(post_id)) = (select auth.uid()));
create policy "wanted_interests: tap I'm interested" on public.wanted_interests
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending'
              and (select private.flag_enabled('wanted'))
              and exists (select 1 from public.wanted_posts p
                          where p.id = post_id and p.author_id <> (select auth.uid())
                            and p.removed_at is null and p.expires_at > now()
                            and not private.is_blocked_between(p.author_id, (select auth.uid()))));
create policy "wanted_interests: withdraw" on public.wanted_interests
  for delete to authenticated using (user_id = (select auth.uid()) and status = 'pending');
-- Accepting creates a link, so it goes through a server function (Phase 13).
revoke update on public.wanted_interests from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table public.notification_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  messages boolean not null default true,
  new_links boolean not null default true,
  intro_requests boolean not null default true,
  announcements boolean not null default true,
  event_reminders boolean not null default true,
  suggestions boolean not null default true,
  birthdays boolean not null default true,
  wanted boolean not null default false,
  checkins boolean not null default false,
  fest_updates boolean not null default false,
  board_chat boolean not null default false,
  quiet_start time not null default '23:00',
  quiet_end time not null default '07:00',
  show_private_previews boolean not null default false,
  ios_hint_shown_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.notification_settings enable row level security;
create trigger notification_settings_updated_at before update on public.notification_settings
  for each row execute function private.set_updated_at();
create policy "notification_settings: owner reads" on public.notification_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notification_settings: owner updates" on public.notification_settings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, delete on public.notification_settings from anon, authenticated;

create or replace function private.create_notification_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_settings (user_id) values (new.id);
  return new;
end;
$$;
create trigger profiles_create_notification_settings after insert on public.profiles
  for each row execute function private.create_notification_settings();

-- Per-board overrides: board chat is off by default; any board can be muted.
create table public.board_notification_prefs (
  user_id uuid not null references public.profiles (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  chat_enabled boolean not null default false,
  muted boolean not null default false,
  primary key (user_id, board_id)
);
alter table public.board_notification_prefs enable row level security;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth_secret text not null check (char_length(auth_secret) <= 100),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- In-app notification feed (also the fallback when push is unavailable).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (char_length(kind) <= 40),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  pushed_at timestamptz
);
create index notifications_user_time on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
create policy "notifications: owner reads" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: owner marks read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: owner deletes" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));
revoke insert, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

do $$
declare t text;
begin
  foreach t in array array['board_notification_prefs', 'push_subscriptions'] loop
    execute format('create policy "%1$s: owner reads" on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner inserts" on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner updates" on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner deletes" on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Fest mode (flag: fest_mode). One config row.
-- ---------------------------------------------------------------------------
create table public.fest_config (
  id smallint primary key default 1 check (id = 1),
  starts_at timestamptz,
  ends_at timestamptz,
  tagline text check (char_length(tagline) <= 120),
  badge_label text check (char_length(badge_label) <= 30),
  theme jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
alter table public.fest_config enable row level security;
insert into public.fest_config (id) values (1);
create policy "fest_config: anyone reads" on public.fest_config
  for select to anon, authenticated using (true);
create policy "fest_config: admin updates" on public.fest_config
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create table public.fest_badges (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.fest_badges enable row level security;
create policy "fest_badges: owner reads" on public.fest_badges
  for select to authenticated using (user_id = (select auth.uid()));
create policy "fest_badges: owner opts in during a fest" on public.fest_badges
  for insert to authenticated
  with check (user_id = (select auth.uid())
              and (select private.flag_enabled('fest_mode'))
              and exists (select 1 from public.fest_config c
                          where c.starts_at <= now() and c.ends_at > now()));
create policy "fest_badges: owner opts out" on public.fest_badges
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- After the pilot: private badges and year-in-links recap (schema only).
-- ---------------------------------------------------------------------------
create table public.badges (
  id text primary key check (id ~ '^[a-z_]+$'),
  name text not null,
  description text not null
);
alter table public.badges enable row level security;
insert into public.badges (id, name, description) values
  ('cross_branch_connector', 'Cross-branch connector', 'Linked with people from 5 branches'),
  ('hostel_hopper', 'Hostel hopper', 'Linked across every bhawan'),
  ('club_crossover', 'Club crossover', 'Linked with members of many different clubs');
create policy "badges: signed-in users read" on public.badges
  for select to authenticated using (true);
create policy "badges: admin writes" on public.badges
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Private by default; the holder chooses what to show.
create table public.user_badges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  badge_id text not null references public.badges (id) on delete cascade,
  earned_at timestamptz not null default now(),
  shown boolean not null default false,
  primary key (user_id, badge_id)
);
alter table public.user_badges enable row level security;
create policy "user_badges: owner reads" on public.user_badges
  for select to authenticated using (user_id = (select auth.uid()));
create policy "user_badges: owner toggles shown" on public.user_badges
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.user_badges from anon, authenticated;
grant update (shown) on public.user_badges to authenticated;

create table public.link_recaps (
  user_id uuid not null references public.profiles (id) on delete cascade,
  year smallint not null,
  summary jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, year)
);
alter table public.link_recaps enable row level security;
create policy "link_recaps: owner reads" on public.link_recaps
  for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.link_recaps from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: chat tables are published; RLS decides who receives each row.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.direct_messages, public.board_chat_messages;
  end if;
end;
$$;
