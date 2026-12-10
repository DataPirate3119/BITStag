-- BITStag Phase 0: foundation
-- Schemas, extensions, shared enums, role model, feature flags, app settings,
-- reference lists (campuses, hostels, branches, places, open-to chips) and the
-- helper functions that RLS policies use.
--
-- Conventions used in every migration:
--   * Every table has Row Level Security enabled. No exceptions.
--   * Tables in schema "public" are reachable through the Supabase API, so each one
--     gets explicit policies. Tables that hold secrets, codes, attempt logs or the
--     student directory live in schema "private", which the API does not expose, and
--     they have RLS enabled with no policies at all (deny everything except the
--     table owner and service code running as a SECURITY DEFINER function).
--   * Policies are written "to authenticated". The anon role only gets read access
--     to harmless reference lists and feature flags.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon;
-- Policies call helper functions in "private", so signed-in users need USAGE on the
-- schema and EXECUTE on those helpers only. They get no table privileges here.
grant usage on schema private to authenticated, service_role;
alter default privileges in schema private revoke execute on functions from public;
alter default privileges in schema private revoke all on tables from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shared enums
-- ---------------------------------------------------------------------------
create type public.visibility as enum ('public', 'linked');
create type public.app_role as enum ('admin', 'moderator');
create type public.account_status as enum ('active', 'pending_review', 'suspended');
create type public.id_verification as enum ('self_asserted', 'verified', 'pending_review', 'mismatch');
create type public.board_type as enum ('club', 'department');
create type public.board_status as enum ('unclaimed', 'active', 'suspended', 'deleted');
create type public.board_member_role as enum ('member', 'coordinator', 'founder');
create type public.how_we_met_tag as enum ('library', 'mess', 'sac', 'class', 'club', 'fest', 'hostel', 'other');
create type public.link_origin as enum ('code', 'qr', 'intro', 'wanted');

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Roles: admin and moderators. Kept in a table so more moderators can be added
-- later without any schema change.
-- ---------------------------------------------------------------------------
create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references auth.users (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table public.user_roles enable row level security;

create or replace function private.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid()) and r.role = p_role
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin');
$$;

-- Admins and moderators can both work the report queue.
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid()) and r.role in ('admin', 'moderator')
  );
$$;

grant execute on function private.has_role(public.app_role), private.is_admin(), private.is_staff()
  to authenticated, service_role;

create policy "user_roles: read own" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "user_roles: admin manages" on public.user_roles
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Feature flags: the admin flips these without an app update.
-- ---------------------------------------------------------------------------
create table public.feature_flags (
  key text primary key check (key ~ '^[a-z_]+$'),
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.feature_flags enable row level security;
create trigger feature_flags_updated_at before update on public.feature_flags
  for each row execute function private.set_updated_at();

create policy "feature_flags: anyone reads" on public.feature_flags
  for select to anon, authenticated using (true);
create policy "feature_flags: admin writes" on public.feature_flags
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

insert into public.feature_flags (key, enabled, description) values
  ('suggestions',     true,  'People you may want to link with'),
  ('intro_requests',  false, 'Introduction requests along a connection chain'),
  ('wanted',          false, 'Campus-wide short Wanted posts'),
  ('checkin_status',  false, 'Opt-in check-in status visible to linked people'),
  ('boards',          false, 'BITSboards for clubs and departments'),
  ('board_events',    false, 'Board events with RSVP'),
  ('board_chat',      false, 'Board member chat'),
  ('fest_mode',       false, 'Fest theme and "I''m here" badge');

create or replace function private.flag_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select f.enabled from public.feature_flags f where f.key = p_key), false);
$$;
grant execute on function private.flag_enabled(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- App settings: configurable values (regexes, caps, retention, dates).
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key text primary key check (key ~ '^[a-z_]+$'),
  value jsonb not null,
  description text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.app_settings enable row level security;
create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function private.set_updated_at();

create policy "app_settings: signed-in users read" on public.app_settings
  for select to authenticated using (true);
create policy "app_settings: admin writes" on public.app_settings
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

insert into public.app_settings (key, value, description) values
  ('allowed_email_domains', '["pilani.bits-pilani.ac.in"]', 'Google account domains allowed to sign up (checked server-side)'),
  ('student_id_regex', '"^20\\d{2}[A-D][0-9A-Z][0-9A-Z]{2}\\d{4}P$"', 'Format check for Student IDs'),
  ('board_coordinator_cap', '6', 'Max coordinators per board, founder included'),
  ('board_chat_retention_days', '90', 'Board chat messages are deleted after this many days'),
  ('academic_year_end', '{"month": 5, "day": 31}', 'Board roles are re-confirmed at this date each year'),
  ('quiet_hours_default', '{"start": "23:00", "end": "07:00"}', 'Default notification quiet hours (Asia/Kolkata)'),
  ('daily_push_cap', '3', 'Max non-message pushes per user per day');

create or replace function private.setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select s.value from public.app_settings s where s.key = p_key;
$$;
grant execute on function private.setting(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Reference lists. A campus column is kept everywhere so other campuses can be
-- added later; v1 is Pilani only.
-- ---------------------------------------------------------------------------
create table public.campuses (
  id text primary key check (id ~ '^[a-z_]+$'),
  name text not null,
  active boolean not null default true
);
alter table public.campuses enable row level security;
insert into public.campuses (id, name) values ('pilani', 'Pilani');

create table public.branches (
  code text primary key check (code ~ '^[A-D][0-9A-Z]$'),
  name text not null,
  sort_order int not null default 0
);
alter table public.branches enable row level security;
insert into public.branches (code, name, sort_order) values
  ('A1', 'Chemical', 1), ('A2', 'Civil', 2), ('A3', 'EEE', 3), ('A4', 'Mechanical', 4),
  ('A5', 'B.Pharm', 5), ('A7', 'CS', 6), ('A8', 'ENI', 7), ('AA', 'ECE', 8),
  ('AB', 'Manufacturing', 9), ('AD', 'MnC', 10), ('AJ', 'Environmental and Sustainability', 11),
  ('AL', 'Pharmaceutical', 12), ('B1', 'Bio', 13), ('B2', 'Chemistry', 14),
  ('B3', 'Economics', 15), ('B4', 'Mathematics', 16), ('B5', 'Physics', 17),
  ('B7', 'Semiconductor and Nanoscience', 18);

create table public.hostels (
  id text primary key check (id ~ '^[a-z_]+$'),
  campus text not null default 'pilani' references public.campuses (id),
  name text not null,
  unique (campus, name)
);
alter table public.hostels enable row level security;
insert into public.hostels (id, name) values
  ('ashok', 'Ashok'), ('bhagirath', 'Bhagirath'), ('budh', 'Budh'), ('cvr', 'CVR'),
  ('gandhi', 'Gandhi'), ('krishna', 'Krishna'), ('malaviya_a', 'Malaviya A'),
  ('malaviya_b', 'Malaviya B'), ('malaviya_c', 'Malaviya C'), ('meera', 'Meera'),
  ('ram', 'Ram'), ('rana_pratap', 'Rana Pratap'), ('shankar', 'Shankar'), ('sr', 'SR'),
  ('vishwakarma', 'Vishwakarma'), ('vyas', 'Vyas');

create table public.campus_places (
  id text primary key check (id ~ '^[a-z0-9_]+$'),
  campus text not null default 'pilani' references public.campuses (id),
  name text not null,
  sort_order int not null default 0,
  unique (campus, name)
);
alter table public.campus_places enable row level security;
insert into public.campus_places (id, name, sort_order) values
  ('library', 'Library', 1), ('sac', 'SAC', 2), ('main_building', 'Main Building (Clock Tower)', 3),
  ('rotunda', 'Rotunda', 4), ('fd1', 'FD-I', 5), ('fd2', 'FD-II', 6), ('fd3', 'FD-III', 7),
  ('ltc', 'LTC', 8), ('cp', 'Connaught Place (CP)', 9), ('nescafe', 'Nescafe', 10),
  ('anc', 'ANC', 11), ('gym_g', 'Gym G', 12), ('medc', 'Med-C', 13);

create table public.open_to_chips (
  id text primary key check (id ~ '^[a-z_]+$'),
  label text not null unique,
  sort_order int not null default 0
);
alter table public.open_to_chips enable row level security;
insert into public.open_to_chips (id, label, sort_order) values
  ('study_partner', 'Study partner', 1),
  ('project_team', 'Project / hackathon team', 2),
  ('club_recruiting', 'Club recruiting', 3),
  ('sports_partner', 'Sports partner', 4),
  ('mentoring', 'Mentoring someone', 5),
  ('looking_for_mentor', 'Looking for a mentor', 6),
  ('casual_chat', 'Casual chat', 7),
  ('ps_internship_tips', 'PS / internship tips', 8);

-- Reference lists: everyone can read, only the admin changes them.
do $$
declare t text;
begin
  foreach t in array array['campuses', 'branches', 'hostels', 'campus_places', 'open_to_chips'] loop
    execute format('create policy "%1$s: anyone reads" on public.%1$I for select to anon, authenticated using (true)', t);
    execute format('create policy "%1$s: admin writes" on public.%1$I for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()))', t);
  end loop;
end;
$$;
