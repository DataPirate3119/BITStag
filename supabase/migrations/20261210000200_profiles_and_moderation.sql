-- BITStag Phase 0: profiles, identity, verification, reports and the audit log.
--
-- Field visibility is stored here, but it is ENFORCED by Postgres functions that
-- mask fields per viewer (built in Phase 2). Other users never read the profiles
-- table directly: the RLS policy only lets you read your own row.

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  campus text not null default 'pilani' references public.campuses (id),
  display_name text not null check (char_length(display_name) between 1 and 80),
  student_id text unique,
  id_verification public.id_verification not null default 'self_asserted',
  branch_code text references public.branches (code),
  hostel_id text references public.hostels (id),
  room_number text check (char_length(room_number) <= 10),
  cgpa numeric(4, 2) check (cgpa >= 0 and cgpa <= 10),
  hometown text check (char_length(hometown) <= 80),
  birthday date check (birthday > date '1950-01-01' and birthday < date '2020-01-01'),
  photo_path text check (char_length(photo_path) <= 300),
  -- "Hide my links list and count". Also removes the user as a middle step in
  -- other people's paths and from constellations. Default off (public).
  links_hidden boolean not null default false,
  rotate_code_on_link boolean not null default false,
  receive_intros boolean not null default true,
  status public.account_status not null default 'active',
  consent_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create index profiles_branch_idx on public.profiles (branch_code);
create index profiles_hostel_idx on public.profiles (hostel_id);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create policy "profiles: read own row" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));
create policy "profiles: update own row" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Users may only change their own editable columns. Status, verification state,
-- campus and timestamps are changed by server functions only.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (
  display_name, student_id, branch_code, hostel_id, room_number, cgpa, hometown,
  birthday, photo_path, links_hidden, rotate_code_on_link, receive_intros,
  consent_at, onboarded_at
) on public.profiles to authenticated;

-- Student ID: validated against the configurable regex, entered once.
create or replace function private.check_student_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_regex text := (private.setting('student_id_regex')) #>> '{}';
begin
  if new.student_id is not null then
    new.student_id := upper(btrim(new.student_id));
    if v_regex is not null and new.student_id !~ v_regex then
      raise exception 'Student ID format is not valid' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'UPDATE'
     and old.student_id is not null
     and new.student_id is distinct from old.student_id
     and current_setting('role', true) = 'authenticated' then
    -- Only the admin can reassign a Student ID, through an admin function that
    -- runs as a definer (Phase 4). Signed-in users cannot change it themselves.
    raise exception 'Student ID can only be set once' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger profiles_student_id before insert or update of student_id on public.profiles
  for each row execute function private.check_student_id();

-- ---------------------------------------------------------------------------
-- Per-field visibility. One row per user, created with the profile.
-- Defaults follow the brief: linked-only for room number, CGPA, birthday, wing.
-- ---------------------------------------------------------------------------
create table public.profile_visibility (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  name public.visibility not null default 'public',
  student_id public.visibility not null default 'public',
  photo public.visibility not null default 'public',
  branch public.visibility not null default 'public',
  departments public.visibility not null default 'public',
  clubs public.visibility not null default 'public',
  sports public.visibility not null default 'public',
  hostel public.visibility not null default 'public',
  wing public.visibility not null default 'linked',
  room_number public.visibility not null default 'linked',
  cgpa public.visibility not null default 'linked',
  hometown public.visibility not null default 'public',
  birthday public.visibility not null default 'linked',
  hobbies public.visibility not null default 'public',
  open_to public.visibility not null default 'public',
  ask_me_about public.visibility not null default 'public',
  updated_at timestamptz not null default now()
);
alter table public.profile_visibility enable row level security;
create trigger profile_visibility_updated_at before update on public.profile_visibility
  for each row execute function private.set_updated_at();
create policy "profile_visibility: read own" on public.profile_visibility
  for select to authenticated using (user_id = (select auth.uid()));
create policy "profile_visibility: update own" on public.profile_visibility
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, delete on public.profile_visibility from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Hobby and sport tags, open-to chips, ask-me-about prompts.
-- ---------------------------------------------------------------------------
create table public.profile_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('hobby', 'sport')),
  tag text not null check (char_length(btrim(tag)) between 1 and 40),
  created_at timestamptz not null default now()
);
create unique index profile_tags_unique on public.profile_tags (user_id, kind, lower(tag));
create index profile_tags_lookup on public.profile_tags (kind, lower(tag));
alter table public.profile_tags enable row level security;

create table public.profile_open_to (
  user_id uuid not null references public.profiles (id) on delete cascade,
  chip_id text not null references public.open_to_chips (id),
  created_at timestamptz not null default now(),
  primary key (user_id, chip_id)
);
create index profile_open_to_chip on public.profile_open_to (chip_id);
alter table public.profile_open_to enable row level security;

create table public.profile_prompts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  position smallint not null check (position between 1 and 3),
  body text not null check (char_length(btrim(body)) between 1 and 80),
  updated_at timestamptz not null default now(),
  primary key (user_id, position)
);
alter table public.profile_prompts enable row level security;

-- Gentle onboarding prompts (one a day, dismissible). Bookkeeping only.
create table public.profile_nudges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  nudge_key text not null check (char_length(nudge_key) <= 40),
  last_shown_at timestamptz,
  dismissed_at timestamptz,
  primary key (user_id, nudge_key)
);
alter table public.profile_nudges enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profile_tags', 'profile_open_to', 'profile_prompts', 'profile_nudges'] loop
    execute format('create policy "%1$s: owner reads" on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner inserts" on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner updates" on public.%1$I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('create policy "%1$s: owner deletes" on public.%1$I for delete to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- Count caps: 5 open-to chips, 20 tags of each kind.
create or replace function private.enforce_profile_caps()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'profile_open_to' then
    if (select count(*) from public.profile_open_to where user_id = new.user_id) >= 5 then
      raise exception 'You can pick up to 5 open-to chips' using errcode = '23514';
    end if;
  elsif tg_table_name = 'profile_tags' then
    if (select count(*) from public.profile_tags where user_id = new.user_id and kind = new.kind) >= 20 then
      raise exception 'Too many tags' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger profile_open_to_cap before insert on public.profile_open_to
  for each row execute function private.enforce_profile_caps();
create trigger profile_tags_cap before insert on public.profile_tags
  for each row execute function private.enforce_profile_caps();

-- ---------------------------------------------------------------------------
-- Sign-up: server-side domain enforcement and profile creation.
-- The Google "hd" hint can be bypassed by a client, so the check lives here: an
-- account outside the allowed domains cannot be created at all.
-- ---------------------------------------------------------------------------
create or replace function private.email_domain_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_email is not null
     and lower(split_part(p_email, '@', 2)) in (
       select lower(d) from jsonb_array_elements_text(coalesce(private.setting('allowed_email_domains'), '[]'::jsonb)) d
     )
     and p_email ~ '^[^@[:space:]]+@[^@[:space:]]+$';
$$;

create or replace function private.enforce_auth_email_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.email_domain_allowed(new.email) then
    raise exception 'Sign-in is limited to BITS Pilani Google accounts' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger enforce_email_domain before insert or update of email on auth.users
  for each row execute function private.enforce_auth_email_domain();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(new.email, '@', 1)
  );
begin
  insert into public.profiles (id, display_name) values (new.id, left(v_name, 80));
  insert into public.profile_visibility (user_id) values (new.id);
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- Student ID verification.
-- The email-to-ID directory is personal data: it lives in "private" (not exposed
-- through the API) and is loaded with scripts/import-student-directory.ts. It is
-- never committed to the repo. Only email and Student ID are stored.
-- ---------------------------------------------------------------------------
create table private.student_directory (
  email text primary key check (email = lower(email)),
  student_id text not null unique,
  batch smallint,
  imported_at timestamptz not null default now()
);
alter table private.student_directory enable row level security;

-- Sign-ups whose ID does not match the directory go to the admin for review
-- instead of being rejected.
create table public.verification_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  submitted_student_id text not null,
  reason text not null check (reason in ('no_directory_entry', 'id_mismatch', 'impersonation_report')),
  status text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  resolution_note text check (char_length(resolution_note) <= 500)
);
create index verification_reviews_open on public.verification_reviews (status, created_at);
alter table public.verification_reviews enable row level security;
create policy "verification_reviews: own or staff read" on public.verification_reviews
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_staff()));
create policy "verification_reviews: staff resolve" on public.verification_reviews
  for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- ---------------------------------------------------------------------------
-- Reports (including impersonation reports) and the audit log.
-- ---------------------------------------------------------------------------
create type public.report_target as enum (
  'user', 'post', 'message', 'intro_request', 'wanted_post', 'announcement', 'board',
  'board_chat_message', 'board_event', 'pinned_link', 'profile_prompt'
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  target_kind public.report_target not null,
  target_id text not null check (char_length(target_id) <= 100),
  is_impersonation boolean not null default false,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  resolution_note text check (char_length(resolution_note) <= 500)
);
create index reports_queue on public.reports (status, created_at);
alter table public.reports enable row level security;
create policy "reports: reporter files" on public.reports
  for insert to authenticated
  with check (reporter_id = (select auth.uid()) and status = 'open' and resolved_by is null);
create policy "reports: reporter or staff reads" on public.reports
  for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_staff()));
create policy "reports: staff resolves" on public.reports
  for update to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- Every admin and coordinator action is written here by server functions.
-- Nothing in the app inserts directly. Never put secrets or codes in details.
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) <= 80),
  target_kind text check (char_length(target_kind) <= 40),
  target_id text check (char_length(target_id) <= 100),
  board_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_board on public.audit_log (board_id, created_at) where board_id is not null;
create index audit_log_time on public.audit_log (created_at);
alter table public.audit_log enable row level security;
create policy "audit_log: admin reads" on public.audit_log
  for select to authenticated using ((select private.is_admin()));
revoke insert, update, delete on public.audit_log from anon, authenticated;

create or replace function private.audit(
  p_action text, p_target_kind text, p_target_id text,
  p_board_id uuid default null, p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, target_kind, target_id, board_id, details)
  values ((select auth.uid()), p_action, p_target_kind, p_target_id, p_board_id, p_details);
$$;
