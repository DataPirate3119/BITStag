-- BITStag Phase 0: secure code generation, BITStag codes, links, blocks,
-- how-we-met notes, wings and Wingtags, and the attempt log used for
-- brute-force limits.
--
-- The redeem/join/rotate functions themselves are built in Phase 3. This
-- migration lays down the tables and the access rules they rely on.

-- ---------------------------------------------------------------------------
-- Cryptographically secure random codes (pgcrypto's gen_random_bytes), using
-- rejection sampling so every symbol is equally likely.
-- ---------------------------------------------------------------------------
create or replace function private.random_code(p_length int, p_alphabet text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n int := char_length(p_alphabet);
  v_limit int := 256 - (256 % v_n);   -- bytes at or above this are rejected
  v_out text := '';
  v_bytes bytea;
  v_b int;
  i int;
begin
  if p_length < 1 or v_n < 2 or v_n > 256 then
    raise exception 'invalid code spec';
  end if;
  while char_length(v_out) < p_length loop
    v_bytes := extensions.gen_random_bytes(32);
    for i in 0 .. 31 loop
      v_b := get_byte(v_bytes, i);
      if v_b < v_limit then
        v_out := v_out || substr(p_alphabet, (v_b % v_n) + 1, 1);
        exit when char_length(v_out) = p_length;
      end if;
    end loop;
  end loop;
  return v_out;
end;
$$;

-- Unambiguous alphabet (no 0/O, 1/I/L) for board keys and board join codes.
create or replace function private.unambiguous_alphabet()
returns text
language sql
immutable
set search_path = ''
as $$ select 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' $$;

-- Constant-time text comparison for codes and keys.
create or replace function private.secure_equals(a text, b text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  ba bytea := convert_to(coalesce(a, ''), 'UTF8');
  bb bytea := convert_to(coalesce(b, ''), 'UTF8');
  diff int := 0;
  i int;
begin
  if length(ba) <> length(bb) then
    -- Still walk the input so timing does not depend on where it differs.
    for i in 0 .. length(ba) - 1 loop
      diff := diff | (get_byte(ba, i) # get_byte(ba, i));
    end loop;
    return false;
  end if;
  for i in 0 .. length(ba) - 1 loop
    diff := diff | (get_byte(ba, i) # get_byte(bb, i));
  end loop;
  return diff = 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- BITStag codes: 6 digits, visible to the owner only (through a function in
-- Phase 3), never readable through the API.
-- ---------------------------------------------------------------------------
create table private.bitstag_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6}$'),
  rotated_at timestamptz not null default now(),
  failures_since_rotation int not null default 0
);
alter table private.bitstag_codes enable row level security;

create or replace function private.create_bitstag_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.bitstag_codes (user_id, code)
  values (new.id, private.random_code(6, '0123456789'));
  return new;
end;
$$;
create trigger profiles_create_code after insert on public.profiles
  for each row execute function private.create_bitstag_code();

-- One log for every code/key attempt: BITStag codes, Wingtags, board secret keys
-- and board join codes. Codes themselves are never logged.
create table private.code_attempts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('bitstag', 'wingtag', 'board_key', 'board_join')),
  sender_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index code_attempts_pair on private.code_attempts (kind, sender_id, target_id, created_at);
create index code_attempts_sender on private.code_attempts (kind, sender_id, created_at);
create index code_attempts_target on private.code_attempts (kind, target_id, created_at);
alter table private.code_attempts enable row level security;

create table private.attempt_locks (
  kind text not null,
  sender_id uuid not null references auth.users (id) on delete cascade,
  target_id uuid not null,
  locked_until timestamptz not null,
  primary key (kind, sender_id, target_id)
);
alter table private.attempt_locks enable row level security;

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked on public.blocks (blocked_id);
alter table public.blocks enable row level security;
create policy "blocks: owner reads" on public.blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
create policy "blocks: owner blocks" on public.blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy "blocks: owner unblocks" on public.blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));
revoke update on public.blocks from anon, authenticated;

create or replace function private.is_blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;
grant execute on function private.is_blocked_between(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Links: symmetric, stored once with user_a < user_b. Created only by server
-- functions (code redeem, accepted intro, accepted Wanted interest).
-- ---------------------------------------------------------------------------
create table public.links (
  id uuid not null default gen_random_uuid() unique,
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  origin public.link_origin not null,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
-- (user_a, user_b) is covered by the primary key; this index serves traversal
-- from the other side, so BFS can expand a node in both directions.
create index links_user_b on public.links (user_b, user_a);
alter table public.links enable row level security;

create or replace function private.are_linked(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.links
    where user_a = least(a, b) and user_b = greatest(a, b)
  );
$$;
grant execute on function private.are_linked(uuid, uuid) to authenticated, service_role;

create policy "links: participants read" on public.links
  for select to authenticated
  using ((select auth.uid()) in (user_a, user_b) or (select private.is_staff()));
create policy "links: participants unlink" on public.links
  for delete to authenticated
  using ((select auth.uid()) in (user_a, user_b));
revoke insert, update on public.links from anon, authenticated;

-- How-we-met notes: one per person per link, visible to the two people only.
-- Deleted with the link on unlink.
create table public.link_notes (
  link_id uuid not null references public.links (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  body text check (char_length(body) <= 100),
  tag public.how_we_met_tag,
  updated_at timestamptz not null default now(),
  primary key (link_id, author_id),
  check (body is not null or tag is not null)
);
alter table public.link_notes enable row level security;

create or replace function private.is_link_participant(p_link uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.links l
    where l.id = p_link and (select auth.uid()) in (l.user_a, l.user_b)
  );
$$;
grant execute on function private.is_link_participant(uuid) to authenticated, service_role;

create policy "link_notes: both people read" on public.link_notes
  for select to authenticated using ((select private.is_link_participant(link_id)));
create policy "link_notes: author writes" on public.link_notes
  for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_link_participant(link_id)));
create policy "link_notes: author edits" on public.link_notes
  for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()) and (select private.is_link_participant(link_id)));
create policy "link_notes: author deletes" on public.link_notes
  for delete to authenticated using (author_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Wings: a named group inside one bhawan, joined with a Wingtag.
-- A wing tie is NOT a link: no linked-only fields, no chat.
-- ---------------------------------------------------------------------------
create table public.wings (
  id uuid primary key default gen_random_uuid(),
  hostel_id text not null references public.hostels (id),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_by uuid references public.profiles (id) on delete set null,
  merged_into uuid references public.wings (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index wings_name_per_hostel on public.wings (hostel_id, lower(btrim(name))) where merged_into is null;
alter table public.wings enable row level security;
-- Wing names are needed to pick a wing to join. Who is in a wing is not
-- exposed here: membership is read through functions that apply the wing
-- field's visibility, blocks and hidden links (Phase 3).
create policy "wings: signed-in users read" on public.wings
  for select to authenticated using (true);
create policy "wings: admin renames or merges" on public.wings
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke insert, delete on public.wings from anon, authenticated;

create table private.wing_codes (
  wing_id uuid primary key references public.wings (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{6}$'),
  rotated_at timestamptz not null default now(),
  failures_since_rotation int not null default 0
);
alter table private.wing_codes enable row level security;

create or replace function private.create_wing_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.wing_codes (wing_id, code)
  values (new.id, private.random_code(6, '0123456789'));
  return new;
end;
$$;
create trigger wings_create_code after insert on public.wings
  for each row execute function private.create_wing_code();

-- At most one wing per student (user_id is the primary key).
create table public.wing_members (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  wing_id uuid not null references public.wings (id) on delete cascade,
  joined_at timestamptz not null default now()
);
create index wing_members_wing on public.wing_members (wing_id);
alter table public.wing_members enable row level security;
create policy "wing_members: read own membership" on public.wing_members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_staff()));
create policy "wing_members: leave" on public.wing_members
  for delete to authenticated using (user_id = (select auth.uid()));
revoke insert, update on public.wing_members from anon, authenticated;
