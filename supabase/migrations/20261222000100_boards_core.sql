-- BITStag Phase 9: BITSboards core.
--
-- Board slots and secret keys (admin), claiming a board with its key
-- (founder, then coordinators up to the cap), following, joining with the
-- board's join code, members, bans, verified roles and announcements.
-- Secret keys are 16 characters from an unambiguous alphabet (~79 bits),
-- shown once, stored only as a SHA-256 hash.

-- Turned on with this phase (the admin can switch it off in Admin > Flags).
update public.feature_flags set enabled = true where key = 'boards';

-- Same unambiguous alphabet as join codes: no I, L, O, 0 or 1.
create or replace function private.board_alphabet()
returns text
language sql
immutable
set search_path = ''
as $$ select 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' $$;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------
create or replace function private.coordinator_cap()
returns int
language sql
stable
security definer
set search_path = ''
as $$ select coalesce((private.setting('board_coordinator_cap') #>> '{}')::int, 6) $$;

-- The next academic-year end (31 May by default) on or after today.
create or replace function private.next_year_end()
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb := coalesce(private.setting('academic_year_end'), '{"month": 5, "day": 31}'::jsonb);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_end date;
begin
  v_end := make_date(extract(year from v_today)::int, (v ->> 'month')::int, (v ->> 'day')::int);
  if v_end < v_today then
    v_end := (v_end + interval '1 year')::date;
  end if;
  return v_end;
end;
$$;

create or replace function private.is_board_banned(p_board uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.board_bans where board_id = p_board and user_id = p_user) $$;

create or replace function private.board_notify(p_board uuid, p_kind text, p_payload jsonb, p_except uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, payload)
  select m.user_id, p_kind, p_payload
  from public.board_members m
  where m.board_id = p_board and m.role in ('founder', 'coordinator') and m.user_id <> coalesce(p_except, '00000000-0000-0000-0000-000000000000'::uuid);
$$;

-- Joining (or claiming) a board: membership, follow and the profile entry.
create or replace function private.board_enrol(p_board uuid, p_user uuid, p_role public.board_member_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.board_members (board_id, user_id, role) values (p_board, p_user, p_role)
  on conflict (board_id, user_id) do update set role = excluded.role;
  insert into public.board_followers (board_id, user_id) values (p_board, p_user) on conflict do nothing;
  insert into public.profile_affiliations (user_id, board_id, source) values (p_user, p_board, 'membership')
  on conflict (user_id, board_id) do update set source = 'membership';
end;
$$;

create or replace function private.ensure_join_code(p_board uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.board_join_codes (board_id, code)
  values (p_board, private.random_code(8, private.board_alphabet()))
  on conflict (board_id) do nothing;
$$;

-- Leaving or being removed takes the board off the profile (hand-added
-- entries stay) and ends verified roles on it.
create or replace function private.board_member_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.profile_affiliations
  where user_id = old.user_id and board_id = old.board_id and source = 'membership';
  delete from public.board_roles where user_id = old.user_id and board_id = old.board_id;
  delete from public.board_role_requests where user_id = old.user_id and board_id = old.board_id and status = 'pending';
  return old;
end;
$$;
drop trigger if exists board_members_left on public.board_members;
create trigger board_members_left after delete on public.board_members
  for each row execute function private.board_member_left();

-- A ban removes the person from the board.
create or replace function private.board_ban_removes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.board_members where board_id = new.board_id and user_id = new.user_id
             and role in ('founder', 'coordinator')) then
    raise exception 'Coordinators must be removed as coordinators before a ban' using errcode = '42501';
  end if;
  delete from public.board_members where board_id = new.board_id and user_id = new.user_id;
  new.banned_by := coalesce(new.banned_by, (select auth.uid()));
  return new;
end;
$$;
drop trigger if exists board_bans_remove on public.board_bans;
create trigger board_bans_remove before insert on public.board_bans
  for each row execute function private.board_ban_removes();

-- ---------------------------------------------------------------------------
-- Admin: slots and keys
-- ---------------------------------------------------------------------------
create or replace function public.admin_board_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.is_admin() then null else coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'name', b.name, 'short_name', b.short_name, 'type', b.type, 'status', b.status,
    'group_label', b.group_label,
    'key', case when k.board_id is null then null else jsonb_build_object(
      'issued_at', k.issued_at, 'failures', k.failures_total, 'disabled_at', k.disabled_at, 'revoked_at', k.revoked_at) end,
    'coordinators', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'role', m.role)
                                               order by m.role desc, p.display_name), '[]'::jsonb)
                     from public.board_members m join public.profiles p on p.id = m.user_id
                     where m.board_id = b.id and m.role in ('founder', 'coordinator')),
    'members', (select count(*) from public.board_members m where m.board_id = b.id)
  ) order by b.type, b.name), '[]'::jsonb) end
  from public.boards b
  left join private.board_keys k on k.board_id = b.id
  where b.status <> 'deleted';
$$;

create or replace function public.admin_create_board(p_name text, p_type public.board_type, p_short_name text, p_description text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into public.boards (name, type, short_name, description)
  values (btrim(p_name), p_type, nullif(btrim(p_short_name), ''), nullif(btrim(p_description), ''))
  returning id into v_id;
  perform private.audit('board_created', 'board', v_id::text, v_id, jsonb_build_object('name', btrim(p_name)));
  return v_id;
end;
$$;

-- Issues a new secret key (replacing any earlier one) and returns it. This
-- is the only time the key exists in readable form.
create or replace function private.issue_board_key(p_board uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_key text := private.random_code(16, private.board_alphabet());
begin
  insert into private.board_keys (board_id, key_hash, issued_at, failures_total, disabled_at, revoked_at)
  values (p_board, private.hash_board_key(v_key), now(), 0, null, null)
  on conflict (board_id) do update
    set key_hash = excluded.key_hash, issued_at = now(), failures_total = 0, disabled_at = null, revoked_at = null;
  return v_key;
end;
$$;

create or replace function public.admin_issue_board_key(p_board uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if not private.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.boards where id = p_board and status in ('unclaimed', 'active')) then
    raise exception 'unknown board' using errcode = '22023';
  end if;
  v_key := private.issue_board_key(p_board);
  perform private.audit('board_key_issued', 'board', p_board::text, p_board);
  return v_key;
end;
$$;

create or replace function public.admin_revoke_board_key(p_board uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    return false;
  end if;
  update private.board_keys set revoked_at = now() where board_id = p_board and revoked_at is null;
  perform private.audit('board_key_revoked', 'board', p_board::text, p_board);
  return found;
end;
$$;

-- The admin can take anyone's coordinator role away, the founder's included
-- (they stay a member). With no founder, the next person to claim becomes it.
create or replace function public.admin_remove_coordinator(p_board uuid, p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    return false;
  end if;
  update public.board_members set role = 'member'
  where board_id = p_board and user_id = p_user and role in ('founder', 'coordinator');
  if not found then
    return false;
  end if;
  perform private.audit('board_coordinator_removed', 'user', p_user::text, p_board, jsonb_build_object('by', 'admin'));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Claiming a board with its secret key
-- ---------------------------------------------------------------------------
create or replace function public.claim_board(p_board uuid, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_board public.boards;
  k private.board_keys;
  v_ok boolean;
  v_role public.board_member_role;
  v_current public.board_member_role;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select * into v_board from public.boards where id = p_board and status in ('unclaimed', 'active');
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  -- One attempt at a time per person, so the limits can't be raced.
  perform pg_advisory_xact_lock(hashtextextended('board-key:' || v_me::text, 0));
  if private.attempts_exhausted('board_key', v_me, p_board) then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;

  select * into k from private.board_keys where board_id = p_board for update;
  -- Compare hashes of equal length; the key itself is never compared.
  v_ok := k.board_id is not null and k.revoked_at is null and k.disabled_at is null
          and k.key_hash = private.hash_board_key(coalesce(p_key, ''));
  if not v_ok then
    perform private.log_attempt('board_key', v_me, p_board, false);
    if k.board_id is not null and k.disabled_at is null and k.revoked_at is null then
      update private.board_keys set failures_total = failures_total + 1 where board_id = p_board
      returning * into k;
      if k.failures_total >= 20 then
        update private.board_keys set disabled_at = now() where board_id = p_board;
        insert into public.notifications (user_id, kind, payload)
        select r.user_id, 'board_key_disabled', jsonb_build_object('board_id', p_board, 'board_name', v_board.name)
        from public.user_roles r where r.role = 'admin';
        perform private.audit('board_key_disabled', 'board', p_board::text, p_board, jsonb_build_object('failures', k.failures_total));
      end if;
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  perform private.log_attempt('board_key', v_me, p_board, true);
  if private.is_board_banned(p_board, v_me) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;

  select role into v_current from public.board_members where board_id = p_board and user_id = v_me;
  if v_current in ('founder', 'coordinator') then
    return jsonb_build_object('ok', true, 'role', v_current);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('board-roles:' || p_board::text, 0));
  if (select count(*) from public.board_members where board_id = p_board and role in ('founder', 'coordinator'))
     >= private.coordinator_cap() then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  v_role := case when exists (select 1 from public.board_members where board_id = p_board and role = 'founder')
                 then 'coordinator' else 'founder' end;

  perform private.board_enrol(p_board, v_me, v_role);
  update public.boards set status = 'active' where id = p_board and status = 'unclaimed';
  perform private.ensure_join_code(p_board);
  perform private.board_notify(p_board, 'new_coordinator',
                               jsonb_build_object('board_id', p_board, 'board_name', v_board.name, 'user_id', v_me), v_me);
  perform private.audit('board_claimed', 'user', v_me::text, p_board, jsonb_build_object('role', v_role));
  return jsonb_build_object('ok', true, 'role', v_role);
end;
$$;

-- Coordinators rotate the key: the new one is returned once, the old stops working.
create or replace function public.rotate_board_key(p_board uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if not private.is_board_coordinator(p_board) or not private.board_is_live(p_board) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from private.board_keys where board_id = p_board and revoked_at is not null) then
    -- A key the admin revoked can only be reissued by the admin.
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_key := private.issue_board_key(p_board);
  perform private.audit('board_key_rotated', 'board', p_board::text, p_board);
  return v_key;
end;
$$;

-- ---------------------------------------------------------------------------
-- Joining with the board's code; leaving
-- ---------------------------------------------------------------------------
create or replace function public.join_board(p_board uuid, p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  c private.board_join_codes;
begin
  if v_me is null or not private.viewer_ok() or not private.flag_enabled('boards') then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if not private.board_is_live(p_board) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if exists (select 1 from public.board_members where board_id = p_board and user_id = v_me) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended('board-join:' || v_me::text, 0));
  if private.attempts_exhausted('board_join', v_me, p_board) then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;
  select * into c from private.board_join_codes where board_id = p_board;
  if c.board_id is null or not c.enabled
     or c.code <> upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) then
    perform private.log_attempt('board_join', v_me, p_board, false);
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  perform private.log_attempt('board_join', v_me, p_board, true);
  if private.is_board_banned(p_board, v_me) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  perform private.board_enrol(p_board, v_me, 'member');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.leave_board(p_board uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_role public.board_member_role;
begin
  select role into v_role from public.board_members where board_id = p_board and user_id = v_me;
  if v_role is null then
    return jsonb_build_object('ok', true);
  end if;
  if v_role = 'founder' then
    return jsonb_build_object('ok', false, 'error', 'founder_must_transfer');
  end if;
  delete from public.board_members where board_id = p_board and user_id = v_me;
  if v_role = 'coordinator' then
    perform private.audit('board_coordinator_left', 'user', v_me::text, p_board);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Coordinator tools
-- ---------------------------------------------------------------------------
create or replace function public.board_manage(p_board uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.is_board_coordinator(p_board) then null else jsonb_build_object(
    'my_role', private.board_role(p_board),
    'cap', private.coordinator_cap(),
    'join_code', c.code, 'join_enabled', coalesce(c.enabled, false), 'join_rotated_at', c.rotated_at,
    'key', (select jsonb_build_object('issued_at', k.issued_at, 'disabled', k.disabled_at is not null, 'revoked', k.revoked_at is not null)
            from private.board_keys k where k.board_id = p_board),
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', p.id, 'name', p.display_name, 'photo_path', p.photo_path, 'role', m.role, 'joined_at', m.joined_at,
                   'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'confirmed_until', r.confirmed_until)
                                                       order by r.title), '[]'::jsonb)
                             from public.board_roles r where r.board_id = p_board and r.user_id = p.id))
                 order by case m.role when 'founder' then 0 when 'coordinator' then 1 else 2 end, p.display_name), '[]'::jsonb)
                from public.board_members m join public.profiles p on p.id = m.user_id
                where m.board_id = p_board),
    'bans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'at', b.created_at)
                                       order by b.created_at desc), '[]'::jsonb)
             from public.board_bans b join public.profiles p on p.id = b.user_id where b.board_id = p_board),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'user_id', q.user_id, 'name', p.display_name,
                                                              'title', q.title, 'at', q.created_at) order by q.created_at), '[]'::jsonb)
                 from public.board_role_requests q join public.profiles p on p.id = q.user_id
                 where q.board_id = p_board and q.status = 'pending')
  ) end
  from (select 1) x
  left join private.board_join_codes c on c.board_id = p_board;
$$;

create or replace function public.rotate_join_code(p_board uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := private.random_code(8, private.board_alphabet());
begin
  if not private.is_board_coordinator(p_board) or not private.board_is_live(p_board) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  insert into private.board_join_codes (board_id, code, enabled, rotated_at) values (p_board, v_code, true, now())
  on conflict (board_id) do update set code = excluded.code, rotated_at = now();
  perform private.audit('board_join_code_rotated', 'board', p_board::text, p_board);
  return v_code;
end;
$$;

create or replace function public.set_join_code_enabled(p_board uuid, p_enabled boolean)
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
  perform private.ensure_join_code(p_board);
  update private.board_join_codes set enabled = coalesce(p_enabled, false) where board_id = p_board;
  perform private.audit(case when p_enabled then 'board_join_enabled' else 'board_join_disabled' end, 'board', p_board::text, p_board);
  return true;
end;
$$;

-- Make a member a coordinator, or a coordinator a member again. The founder
-- can't be changed here.
create or replace function public.set_board_coordinator(p_board uuid, p_user uuid, p_coordinator boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role public.board_member_role;
  v_name text;
begin
  if not private.is_board_coordinator(p_board) or not private.board_is_live(p_board) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('board-roles:' || p_board::text, 0));
  select role into v_role from public.board_members where board_id = p_board and user_id = p_user;
  if v_role is null or v_role = 'founder' then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if p_coordinator then
    if v_role = 'coordinator' then
      return jsonb_build_object('ok', true);
    end if;
    if (select count(*) from public.board_members where board_id = p_board and role in ('founder', 'coordinator'))
       >= private.coordinator_cap() then
      return jsonb_build_object('ok', false, 'error', 'full');
    end if;
    update public.board_members set role = 'coordinator' where board_id = p_board and user_id = p_user;
    select name into v_name from public.boards where id = p_board;
    perform private.board_notify(p_board, 'new_coordinator',
                                 jsonb_build_object('board_id', p_board, 'board_name', v_name, 'user_id', p_user), (select auth.uid()));
    perform private.audit('board_coordinator_added', 'user', p_user::text, p_board);
  else
    update public.board_members set role = 'member' where board_id = p_board and user_id = p_user;
    perform private.audit('board_coordinator_removed', 'user', p_user::text, p_board);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.transfer_board_founder(p_board uuid, p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if private.board_role(p_board) is distinct from 'founder' then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if not exists (select 1 from public.board_members where board_id = p_board and user_id = p_user and role = 'coordinator') then
    return jsonb_build_object('ok', false, 'error', 'not_coordinator');
  end if;
  update public.board_members set role = 'coordinator' where board_id = p_board and user_id = v_me;
  update public.board_members set role = 'founder' where board_id = p_board and user_id = p_user;
  perform private.audit('board_founder_transferred', 'user', p_user::text, p_board, jsonb_build_object('from', v_me));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.remove_board_member(p_board uuid, p_user uuid, p_ban boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_board_coordinator(p_board) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if exists (select 1 from public.board_members where board_id = p_board and user_id = p_user and role <> 'member') then
    return jsonb_build_object('ok', false, 'error', 'is_coordinator');
  end if;
  if p_ban then
    insert into public.board_bans (board_id, user_id, banned_by) values (p_board, p_user, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.board_members where board_id = p_board and user_id = p_user;
  end if;
  perform private.audit(case when p_ban then 'board_member_banned' else 'board_member_removed' end, 'user', p_user::text, p_board);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.unban_board_member(p_board uuid, p_user uuid)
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
  delete from public.board_bans where board_id = p_board and user_id = p_user;
  perform private.audit('board_member_unbanned', 'user', p_user::text, p_board);
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Verified roles: only for current members, valid until the next academic
-- year end; coordinators re-confirm them, and expired ones are removed daily.
-- ---------------------------------------------------------------------------
create or replace function private.prepare_board_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.board_members where board_id = new.board_id and user_id = new.user_id) then
    raise exception 'Verified roles are for members of the board' using errcode = '23514';
  end if;
  new.title := btrim(new.title);
  new.confirmed_until := private.next_year_end();
  new.granted_at := now();
  return new;
end;
$$;
drop trigger if exists board_roles_prepare on public.board_roles;
create trigger board_roles_prepare before insert on public.board_roles
  for each row execute function private.prepare_board_role();

create or replace function public.decide_role_request(p_request uuid, p_approve boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  q public.board_role_requests;
begin
  select * into q from public.board_role_requests where id = p_request and status = 'pending' for update;
  if not found or not private.is_board_coordinator(q.board_id) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  update public.board_role_requests
  set status = case when p_approve then 'approved' else 'declined' end, decided_by = (select auth.uid()), decided_at = now()
  where id = p_request;
  if p_approve then
    insert into public.board_roles (board_id, user_id, title, granted_by)
    values (q.board_id, q.user_id, q.title, (select auth.uid()))
    on conflict (board_id, user_id, title) do nothing;
  end if;
  perform private.audit(case when p_approve then 'board_role_approved' else 'board_role_declined' end,
                        'user', q.user_id::text, q.board_id, jsonb_build_object('title', q.title));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.reconfirm_board_role(p_role uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_board uuid;
begin
  select board_id into v_board from public.board_roles where id = p_role;
  if v_board is null or not private.is_board_coordinator(v_board) then
    return false;
  end if;
  update public.board_roles set confirmed_until = private.next_year_end() + case
    when private.next_year_end() - (now() at time zone 'Asia/Kolkata')::date < 45 then interval '1 year' else interval '0' end
  where id = p_role;
  return true;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-expire-board-roles', '30 19 * * *',
                          $c$delete from public.board_roles where confirmed_until < (now() at time zone 'Asia/Kolkata')::date$c$);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Announcements: optional image, alert followers and members
-- ---------------------------------------------------------------------------
create or replace function private.prepare_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.image_path is not null and new.image_path !~ ('^' || new.board_id::text || '/[a-z0-9-]+\.webp$') then
    raise exception 'The image must be in the board''s folder' using errcode = '22023';
  end if;
  new.title := btrim(new.title);
  new.created_at := clock_timestamp();
  return new;
end;
$$;
drop trigger if exists announcements_prepare on public.announcements;
create trigger announcements_prepare before insert on public.announcements
  for each row execute function private.prepare_announcement();

create or replace function private.announce_to_followers()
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
  select u.user_id, 'announcement',
         jsonb_build_object('board_id', new.board_id, 'board_name', v_name, 'announcement_id', new.id, 'title', new.title)
  from (select user_id from public.board_followers where board_id = new.board_id
        union
        select user_id from public.board_members where board_id = new.board_id) u
  where u.user_id <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000'::uuid);
  return new;
end;
$$;
drop trigger if exists announcements_notify on public.announcements;
create trigger announcements_notify after insert on public.announcements
  for each row execute function private.announce_to_followers();

-- Announcement images: readable while the announcement is.
create or replace function private.can_view_announcement_image(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.announcements a
    where a.image_path = p_name
      and (private.is_staff() or private.is_board_coordinator(a.board_id)
           or (a.removed_at is null and private.flag_enabled('boards') and private.board_is_live(a.board_id)
               and (private.follows_board(a.board_id) or private.is_board_member(a.board_id))))
  );
$$;
drop policy if exists "announcement images: readers" on storage.objects;
create policy "announcement images: readers" on storage.objects
  for select to authenticated
  using (bucket_id = 'announcement-images' and private.can_view_announcement_image(name));

-- Queue removed announcement images for the cleanup job.
create or replace function private.queue_announcement_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.image_path is not null then
    insert into private.file_cleanup (bucket, path) values ('announcement-images', old.image_path);
  end if;
  return old;
end;
$$;
drop trigger if exists announcements_queue_file on public.announcements;
create trigger announcements_queue_file after delete on public.announcements
  for each row execute function private.queue_announcement_file();

-- ---------------------------------------------------------------------------
-- Reading boards
-- ---------------------------------------------------------------------------
create or replace function public.list_boards()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and (private.flag_enabled('boards') or private.is_admin())) then '[]'::jsonb
  else coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id, 'name', b.name, 'short_name', b.short_name, 'type', b.type, 'status', b.status,
    'group_label', b.group_label, 'description', b.description, 'logo_path', b.logo_path,
    'members', (select count(*) from public.board_members m where m.board_id = b.id),
    'followers', (select count(*) from public.board_followers f where f.board_id = b.id),
    'following', exists (select 1 from public.board_followers f where f.board_id = b.id and f.user_id = (select auth.uid())),
    'my_role', (select m.role from public.board_members m where m.board_id = b.id and m.user_id = (select auth.uid()))
  ) order by b.type, b.name), '[]'::jsonb) end
  from public.boards b
  where b.status in ('unclaimed', 'active');
$$;

-- The public side of a person on a board: a card, plus verified roles.
create or replace function private.board_person(p_board uuid, p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.person_card((select auth.uid()), p_user) || jsonb_build_object(
    'roles', (select coalesce(jsonb_agg(r.title order by r.title), '[]'::jsonb)
              from public.board_roles r where r.board_id = p_board and r.user_id = p_user));
$$;

create or replace function public.board_page(p_board uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  b public.boards;
  v_role public.board_member_role;
  v_can_read boolean;
begin
  if v_me is null or not private.viewer_ok() then
    return null;
  end if;
  select * into b from public.boards where id = p_board;
  if not found or not (b.status in ('unclaimed', 'active') or private.is_admin() or private.is_board_coordinator(p_board)) then
    return null;
  end if;
  if not (private.flag_enabled('boards') or private.is_admin()) then
    return null;
  end if;
  v_role := private.board_role(p_board);
  v_can_read := v_role is not null or private.follows_board(p_board) or private.is_staff();
  return jsonb_build_object(
    'id', b.id, 'name', b.name, 'short_name', b.short_name, 'type', b.type, 'status', b.status,
    'group_label', b.group_label, 'description', b.description, 'logo_path', b.logo_path,
    'members_count', (select count(*) from public.board_members m where m.board_id = p_board),
    'followers_count', (select count(*) from public.board_followers f where f.board_id = p_board),
    'me', jsonb_build_object(
      'role', v_role,
      'following', private.follows_board(p_board),
      'banned', private.is_board_banned(p_board, v_me),
      'pending_role', (select q.title from public.board_role_requests q
                       where q.board_id = p_board and q.user_id = v_me and q.status = 'pending'),
      'roles', (select coalesce(jsonb_agg(r.title order by r.title), '[]'::jsonb)
                from public.board_roles r where r.board_id = p_board and r.user_id = v_me)),
    'coordinators', (select coalesce(jsonb_agg(private.board_person(p_board, m.user_id) || jsonb_build_object('board_role', m.role)
                                               order by m.role desc, m.joined_at), '[]'::jsonb)
                     from public.board_members m
                     where m.board_id = p_board and m.role in ('founder', 'coordinator')
                       and private.profile_listed(m.user_id) and not private.is_blocked_between(m.user_id, v_me)),
    -- Public list: members who show this kind of board publicly on their
    -- profile (plus yourself). Coordinators are listed above.
    'members', (select coalesce(jsonb_agg(private.board_person(p_board, m.user_id) order by m.joined_at), '[]'::jsonb)
                from (select m.user_id, m.joined_at from public.board_members m
                      join public.profile_visibility v on v.user_id = m.user_id
                      where m.board_id = p_board and m.role = 'member'
                        and (m.user_id = v_me
                             or ((case when b.type = 'club' then v.clubs else v.departments end) = 'public'
                                 and private.profile_listed(m.user_id)
                                 and not private.is_blocked_between(m.user_id, v_me)))
                      order by m.joined_at limit 200) m),
    'announcements', case when v_can_read then (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'image_path', a.image_path,
                                                   'created_at', a.created_at) order by a.created_at desc), '[]'::jsonb)
      from (select * from public.announcements a where a.board_id = p_board and a.removed_at is null
            order by a.created_at desc limit 20) a) end
  );
end;
$$;

-- Announcements from boards you follow or belong to, newest first.
create or replace function public.home_announcements(p_limit int default 10)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('boards')) then '[]'::jsonb
  else coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'title', a.title, 'body', a.body, 'image_path', a.image_path, 'created_at', a.created_at,
    'board', jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name, 'logo_path', b.logo_path)
  ) order by a.created_at desc), '[]'::jsonb) end
  from (
    select a.* from public.announcements a
    where a.removed_at is null
      and a.board_id in (select board_id from public.board_followers where user_id = (select auth.uid())
                         union select board_id from public.board_members where user_id = (select auth.uid()))
    order by a.created_at desc
    limit least(greatest(coalesce(p_limit, 10), 1), 50)
  ) a
  join public.boards b on b.id = a.board_id and b.status = 'active';
$$;

-- Verified roles shown on a profile, only for boards the profile shows to this viewer.
create or replace function public.profile_board_roles(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('board_id', b.id, 'board', coalesce(b.short_name, b.name), 'title', r.title)
                            order by b.name, r.title), '[]'::jsonb)
  from public.board_roles r
  join public.boards b on b.id = r.board_id and b.status = 'active'
  join public.profile_visibility v on v.user_id = r.user_id
  where r.user_id = p_user
    and private.viewer_ok()
    and (p_user = (select auth.uid()) or (private.profile_listed(p_user) and not private.is_blocked_between(p_user, (select auth.uid()))))
    and private.field_visible(private.relation_to((select auth.uid()), p_user),
                              case when b.type = 'club' then v.clubs else v.departments end);
$$;

-- ---------------------------------------------------------------------------
-- Hardening (Phase 9 security review)
-- ---------------------------------------------------------------------------
-- Coordinators may fix an announcement's wording, nothing else: changing
-- created_at would dodge the daily limit, image_path could point at another
-- board's image, removed_at would undo moderation.
revoke update on public.announcements from anon, authenticated;
grant update (title, body) on public.announcements to authenticated;
-- Role requests are decided only through decide_role_request().
revoke update on public.board_role_requests from anon, authenticated;

-- Max 2 announcements per board per day, one insert per board at a time so
-- two parallel posts can't both pass the count.
create or replace function private.enforce_announcement_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('announce:' || new.board_id::text, 0));
  if (select count(*) from public.announcements
      where board_id = new.board_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'This board has already posted 2 announcements today' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.board_alphabet(), private.coordinator_cap(), private.next_year_end(), private.is_board_banned(uuid, uuid),
  private.board_notify(uuid, text, jsonb, uuid), private.board_enrol(uuid, uuid, public.board_member_role),
  private.ensure_join_code(uuid), private.board_member_left(), private.board_ban_removes(), private.issue_board_key(uuid),
  private.prepare_board_role(), private.prepare_announcement(), private.announce_to_followers(),
  private.queue_announcement_file(), private.board_person(uuid, uuid)
from public, anon, authenticated;
revoke execute on function private.can_view_announcement_image(text) from public, anon;
grant execute on function private.can_view_announcement_image(text) to authenticated;

revoke execute on function
  public.admin_board_list(), public.admin_create_board(text, public.board_type, text, text),
  public.admin_issue_board_key(uuid), public.admin_revoke_board_key(uuid), public.admin_remove_coordinator(uuid, uuid),
  public.claim_board(uuid, text), public.rotate_board_key(uuid), public.join_board(uuid, text), public.leave_board(uuid),
  public.board_manage(uuid), public.rotate_join_code(uuid), public.set_join_code_enabled(uuid, boolean),
  public.set_board_coordinator(uuid, uuid, boolean), public.transfer_board_founder(uuid, uuid),
  public.remove_board_member(uuid, uuid, boolean), public.unban_board_member(uuid, uuid),
  public.decide_role_request(uuid, boolean), public.reconfirm_board_role(uuid),
  public.list_boards(), public.board_page(uuid), public.home_announcements(int), public.profile_board_roles(uuid)
from public, anon;
grant execute on function
  public.admin_board_list(), public.admin_create_board(text, public.board_type, text, text),
  public.admin_issue_board_key(uuid), public.admin_revoke_board_key(uuid), public.admin_remove_coordinator(uuid, uuid),
  public.claim_board(uuid, text), public.rotate_board_key(uuid), public.join_board(uuid, text), public.leave_board(uuid),
  public.board_manage(uuid), public.rotate_join_code(uuid), public.set_join_code_enabled(uuid, boolean),
  public.set_board_coordinator(uuid, uuid, boolean), public.transfer_board_founder(uuid, uuid),
  public.remove_board_member(uuid, uuid, boolean), public.unban_board_member(uuid, uuid),
  public.decide_role_request(uuid, boolean), public.reconfirm_board_role(uuid),
  public.list_boards(), public.board_page(uuid), public.home_announcements(int), public.profile_board_roles(uuid)
to authenticated;
