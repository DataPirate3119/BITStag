-- BITStag Phase 3: BITStag codes, redeeming them to link, unlink, block,
-- how-we-met notes, and wings with Wingtags.
--
-- Codes and Wingtags never leave the database except to their owner (or to
-- the wing's members). Every redeem/join attempt goes through the functions
-- below, which apply the brute-force limits from the brief:
--   * constant-time comparison and one generic error for a wrong code
--   * 5 failures per sender and target in 24h locks that pair for 24h
--   * 20 failures per sender per day (per kind) stops further tries
--   * 10 failures from anyone since the last rotation rotates the code and
--     tells the owner (or the wing's members)
--   * every attempt is logged, without the code

-- ---------------------------------------------------------------------------
-- Shared attempt limits
-- ---------------------------------------------------------------------------
create or replace function private.attempts_exhausted(p_kind text, p_sender uuid, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from private.attempt_locks
           where kind = p_kind and sender_id = p_sender and target_id = p_target and locked_until > now())
      or (select count(*) from private.code_attempts
          where kind = p_kind and sender_id = p_sender and not success
            and created_at > now() - interval '24 hours') >= 20;
$$;

create or replace function private.log_attempt(p_kind text, p_sender uuid, p_target uuid, p_success boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.code_attempts (kind, sender_id, target_id, success)
  values (p_kind, p_sender, p_target, p_success);
  if not p_success and (
       select count(*) from private.code_attempts
       where kind = p_kind and sender_id = p_sender and target_id = p_target and not success
         and created_at > now() - interval '24 hours') >= 5 then
    insert into private.attempt_locks (kind, sender_id, target_id, locked_until)
    values (p_kind, p_sender, p_target, now() + interval '24 hours')
    on conflict (kind, sender_id, target_id) do update set locked_until = excluded.locked_until;
  end if;
end;
$$;

-- Digits only, at most 12 characters, so odd input cannot slow the compare.
create or replace function private.clean_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$ select left(regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g'), 12) $$;

create or replace function private.new_six_digits()
returns text
language sql
volatile
security definer
set search_path = ''
as $$ select private.random_code(6, '0123456789') $$;

-- ---------------------------------------------------------------------------
-- My BITStag code
-- ---------------------------------------------------------------------------
create or replace function public.my_code()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('code', c.code, 'rotated_at', c.rotated_at)
  from private.bitstag_codes c
  where c.user_id = (select auth.uid()) and private.viewer_ok();
$$;

create or replace function public.rotate_my_code()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  r jsonb;
begin
  if v_me is null or not private.viewer_ok() then
    return null;
  end if;
  update private.bitstag_codes
  set code = private.new_six_digits(), rotated_at = now(), failures_since_rotation = 0
  where user_id = v_me
  returning jsonb_build_object('code', code, 'rotated_at', rotated_at) into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Redeem: target AND code are both required. Returns
-- {ok: true, link_id, already?} or {ok: false, error} where error is one of
-- not_allowed | self | unavailable | too_many | invalid.
-- ---------------------------------------------------------------------------
create or replace function public.redeem_code(p_target uuid, p_code text, p_via text default 'code')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_code private.bitstag_codes;
  v_link uuid;
  v_failures int;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if p_via is null or p_via not in ('code', 'qr') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_target is null then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if p_target = v_me then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  if not private.profile_listed(p_target) or private.is_blocked_between(v_me, p_target) then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;

  select id into v_link from public.links
  where user_a = least(v_me, p_target) and user_b = greatest(v_me, p_target);
  if v_link is not null then
    return jsonb_build_object('ok', true, 'link_id', v_link, 'already', true);
  end if;

  -- One redeem at a time per sender, so the daily limit cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('bitstag-redeem:' || v_me::text, 0));
  if private.attempts_exhausted('bitstag', v_me, p_target) then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  select * into v_code from private.bitstag_codes where user_id = p_target for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;

  if not private.secure_equals(private.clean_code(p_code), v_code.code) then
    perform private.log_attempt('bitstag', v_me, p_target, false);
    update private.bitstag_codes set failures_since_rotation = failures_since_rotation + 1
    where user_id = p_target
    returning failures_since_rotation into v_failures;
    if v_failures >= 10 then
      update private.bitstag_codes
      set code = private.new_six_digits(), rotated_at = now(), failures_since_rotation = 0
      where user_id = p_target;
      insert into public.notifications (user_id, kind, payload)
      values (p_target, 'code_auto_rotated', '{}'::jsonb);
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  perform private.log_attempt('bitstag', v_me, p_target, true);
  insert into public.links (user_a, user_b, origin)
  values (least(v_me, p_target), greatest(v_me, p_target), p_via::public.link_origin)
  on conflict (user_a, user_b) do nothing
  returning id into v_link;
  if v_link is null then
    select id into v_link from public.links
    where user_a = least(v_me, p_target) and user_b = greatest(v_me, p_target);
    return jsonb_build_object('ok', true, 'link_id', v_link, 'already', true);
  end if;

  if (select rotate_code_on_link from public.profiles where id = p_target) then
    update private.bitstag_codes
    set code = private.new_six_digits(), rotated_at = now(), failures_since_rotation = 0
    where user_id = p_target;
  end if;
  insert into public.notifications (user_id, kind, payload)
  values (p_target, 'new_link', jsonb_build_object('user_id', v_me, 'link_id', v_link));
  return jsonb_build_object('ok', true, 'link_id', v_link);
end;
$$;

-- ---------------------------------------------------------------------------
-- Unlink and block
-- ---------------------------------------------------------------------------
create or replace function public.unlink(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  n int;
begin
  if v_me is null or p_user is null then
    return false;
  end if;
  delete from public.links where user_a = least(v_me, p_user) and user_b = greatest(v_me, p_user);
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- A block ends any link between the two people (and with it their notes and
-- chat access), whether it is made through block_user or straight into the
-- table.
create or replace function private.block_removes_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.links
  where user_a = least(new.blocker_id, new.blocked_id) and user_b = greatest(new.blocker_id, new.blocked_id);
  return new;
end;
$$;
create trigger blocks_remove_link after insert on public.blocks
  for each row execute function private.block_removes_link();

create or replace function public.block_user(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null or p_user is null or p_user = v_me or not private.viewer_ok()
     or not exists (select 1 from public.profiles where id = p_user) then
    return false;
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (v_me, p_user)
  on conflict (blocker_id, blocked_id) do nothing;
  return true;
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  n int;
begin
  delete from public.blocks where blocker_id = v_me and blocked_id = p_user;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- The people I blocked, with their name only where it is public.
create or replace function public.my_blocks()
returns table (id uuid, name text, blocked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
         case when v.name = 'public' then p.display_name end,
         b.created_at
  from public.blocks b
  join public.profiles p on p.id = b.blocked_id
  join public.profile_visibility v on v.user_id = p.id
  where b.blocker_id = (select auth.uid())
  order by b.created_at desc;
$$;

-- How-we-met notes go through the same word filter as profile text.
create trigger link_notes_filter before insert or update of body on public.link_notes
  for each row execute function private.filter_profile_text();

-- ---------------------------------------------------------------------------
-- My links, with my own how-we-met note. Linked people see every field.
-- ---------------------------------------------------------------------------
create or replace function public.my_links(p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, name text, photo_path text, branch_code text, hostel_name text,
  link_id uuid, linked_at timestamptz, note_body text, note_tag public.how_we_met_tag
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.photo_path, p.branch_code, h.name,
         l.id, l.created_at, n.body, n.tag
  from public.links l
  join public.profiles p
    on p.id = case when l.user_a = (select auth.uid()) then l.user_b else l.user_a end
  left join public.hostels h on h.id = p.hostel_id
  left join public.link_notes n on n.link_id = l.id and n.author_id = (select auth.uid())
  where (select auth.uid()) in (l.user_a, l.user_b)
    and private.viewer_ok()
    and p.onboarded_at is not null and p.status <> 'suspended'
  order by l.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- ---------------------------------------------------------------------------
-- Wings
-- ---------------------------------------------------------------------------

-- Changing bhawan takes you out of your wing.
create or replace function private.leave_wing_on_hostel_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.wing_members where user_id = new.id;
  return new;
end;
$$;
create trigger profiles_hostel_leaves_wing after update of hostel_id on public.profiles
  for each row when (old.hostel_id is distinct from new.hostel_id)
  execute function private.leave_wing_on_hostel_change();

create or replace function public.create_wing(p_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_hostel text;
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_wing uuid;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select hostel_id into v_hostel from public.profiles where id = v_me;
  if v_hostel is null then
    return jsonb_build_object('ok', false, 'error', 'no_hostel');
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  if private.contains_blocked_word(v_name) then
    return jsonb_build_object('ok', false, 'error', 'name_not_allowed');
  end if;
  select id into v_wing from public.wings
  where hostel_id = v_hostel and lower(btrim(name)) = lower(v_name) and merged_into is null;
  if v_wing is not null then
    return jsonb_build_object('ok', false, 'error', 'exists', 'wing_id', v_wing);
  end if;
  if (select count(*) from public.wings
      where created_by = v_me and created_at > now() - interval '24 hours') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  begin
    insert into public.wings (hostel_id, name, created_by) values (v_hostel, v_name, v_me)
    returning id into v_wing;
  exception when unique_violation then
    -- Someone created the same name a moment ago.
    select id into v_wing from public.wings
    where hostel_id = v_hostel and lower(btrim(name)) = lower(v_name) and merged_into is null;
    return jsonb_build_object('ok', false, 'error', 'exists', 'wing_id', v_wing);
  end;
  delete from public.wing_members where user_id = v_me;
  insert into public.wing_members (user_id, wing_id) values (v_me, v_wing);
  return jsonb_build_object('ok', true, 'wing_id', v_wing);
end;
$$;

-- My wing with its live Wingtag (members only).
create or replace function public.my_wing()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id, 'name', w.name,
    'hostel', jsonb_build_object('id', h.id, 'name', h.name),
    'code', c.code, 'rotated_at', c.rotated_at,
    'member_count', (select count(*) from public.wing_members x where x.wing_id = w.id)
  )
  from public.wing_members m
  join public.wings w on w.id = m.wing_id
  join public.hostels h on h.id = w.hostel_id
  join private.wing_codes c on c.wing_id = w.id
  where m.user_id = (select auth.uid()) and private.viewer_ok();
$$;

create or replace function public.rotate_wingtag()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_wing uuid;
  r jsonb;
begin
  if not private.viewer_ok() then
    return null;
  end if;
  select wing_id into v_wing from public.wing_members where user_id = (select auth.uid());
  if v_wing is null then
    return null;
  end if;
  update private.wing_codes
  set code = private.new_six_digits(), rotated_at = now(), failures_since_rotation = 0
  where wing_id = v_wing
  returning jsonb_build_object('code', code, 'rotated_at', rotated_at) into r;
  return r;
end;
$$;

-- Join: wing AND Wingtag both required. Errors: not_allowed | unavailable |
-- no_hostel | wrong_hostel | too_many | invalid.
create or replace function public.join_wing(p_wing uuid, p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  w public.wings;
  v_hostel text;
  v_code private.wing_codes;
  v_failures int;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select * into w from public.wings where id = p_wing;
  if not found or w.merged_into is not null then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  select hostel_id into v_hostel from public.profiles where id = v_me;
  if v_hostel is null then
    return jsonb_build_object('ok', false, 'error', 'no_hostel');
  end if;
  if v_hostel <> w.hostel_id then
    return jsonb_build_object('ok', false, 'error', 'wrong_hostel');
  end if;
  if exists (select 1 from public.wing_members where user_id = v_me and wing_id = w.id) then
    return jsonb_build_object('ok', true, 'wing_id', w.id, 'already', true);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('wingtag-join:' || v_me::text, 0));
  if private.attempts_exhausted('wingtag', v_me, w.id) then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  select * into v_code from private.wing_codes where wing_id = w.id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;

  if not private.secure_equals(private.clean_code(p_code), v_code.code) then
    perform private.log_attempt('wingtag', v_me, w.id, false);
    update private.wing_codes set failures_since_rotation = failures_since_rotation + 1
    where wing_id = w.id
    returning failures_since_rotation into v_failures;
    if v_failures >= 10 then
      update private.wing_codes
      set code = private.new_six_digits(), rotated_at = now(), failures_since_rotation = 0
      where wing_id = w.id;
      insert into public.notifications (user_id, kind, payload)
      select m.user_id, 'wingtag_auto_rotated', jsonb_build_object('wing_id', w.id)
      from public.wing_members m where m.wing_id = w.id;
    end if;
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  perform private.log_attempt('wingtag', v_me, w.id, true);
  delete from public.wing_members where user_id = v_me;
  insert into public.wing_members (user_id, wing_id) values (v_me, w.id);
  return jsonb_build_object('ok', true, 'wing_id', w.id);
end;
$$;

create or replace function public.leave_wing()
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int;
begin
  delete from public.wing_members where user_id = (select auth.uid());
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Members of a wing that the caller may see: someone shows only when the
-- caller can see their wing field, they have not hidden their links, and
-- there is no block either way. The caller always sees themselves.
create or replace function public.wing_members_visible(p_wing uuid)
returns table (id uuid, name text, photo_path text, branch_code text, is_me boolean, linked boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id)
  select p.id,
         case when private.field_visible(r.rel, v.name) then p.display_name end,
         case when private.field_visible(r.rel, v.photo) then p.photo_path end,
         case when private.field_visible(r.rel, v.branch) then p.branch_code end,
         r.rel = 'self',
         r.rel = 'linked'
  from public.wing_members m
  cross join me
  join public.profiles p on p.id = m.user_id
  join public.profile_visibility v on v.user_id = p.id
  cross join lateral (select private.relation_to(me.id, p.id) as rel) r
  where m.wing_id = p_wing
    and private.viewer_ok()
    and p.onboarded_at is not null and p.status <> 'suspended'
    and (r.rel = 'self'
         or (r.rel <> 'blocked' and not p.links_hidden and private.field_visible(r.rel, v.wing)))
  order by (r.rel = 'self') desc, p.display_name
  limit 200;
$$;

-- ---------------------------------------------------------------------------
-- How the caller relates to someone: link, notes, wingies. Null when the
-- caller may not see that person.
-- ---------------------------------------------------------------------------
create or replace function public.relation_details(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  rel text;
  l public.links;
  v_wing_vis public.visibility;
  v_wingies boolean := false;
begin
  if v_me is null or not private.viewer_ok() or not private.profile_listed(p_user) then
    return null;
  end if;
  rel := private.relation_to(v_me, p_user);
  if rel = 'blocked' then
    return null;
  end if;
  if rel = 'self' then
    return jsonb_build_object('relation', 'self');
  end if;

  select wing into v_wing_vis from public.profile_visibility where user_id = p_user;
  if private.field_visible(rel, v_wing_vis) then
    select exists (
      select 1 from public.wing_members a join public.wing_members b on a.wing_id = b.wing_id
      where a.user_id = v_me and b.user_id = p_user
    ) into v_wingies;
  end if;

  select * into l from public.links
  where user_a = least(v_me, p_user) and user_b = greatest(v_me, p_user);

  return jsonb_build_object(
    'relation', rel,
    'wingies', v_wingies,
    'link', case when l.id is null then null else jsonb_build_object(
      'id', l.id,
      'created_at', l.created_at,
      'origin', l.origin,
      'my_note', (select jsonb_build_object('body', n.body, 'tag', n.tag)
                  from public.link_notes n where n.link_id = l.id and n.author_id = v_me),
      'their_note', (select jsonb_build_object('body', n.body, 'tag', n.tag)
                     from public.link_notes n where n.link_id = l.id and n.author_id = p_user)
    ) end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: private helpers are internal; the public functions are for
-- signed-in users only.
-- ---------------------------------------------------------------------------
revoke execute on function
  private.attempts_exhausted(text, uuid, uuid),
  private.log_attempt(text, uuid, uuid, boolean),
  private.clean_code(text),
  private.new_six_digits(),
  private.block_removes_link(),
  private.leave_wing_on_hostel_change()
from public, anon, authenticated;

revoke execute on function
  public.my_code(),
  public.rotate_my_code(),
  public.redeem_code(uuid, text, text),
  public.unlink(uuid),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.my_blocks(),
  public.my_links(int, int),
  public.create_wing(text),
  public.my_wing(),
  public.rotate_wingtag(),
  public.join_wing(uuid, text),
  public.leave_wing(),
  public.wing_members_visible(uuid),
  public.relation_details(uuid)
from public, anon;

grant execute on function
  public.my_code(),
  public.rotate_my_code(),
  public.redeem_code(uuid, text, text),
  public.unlink(uuid),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.my_blocks(),
  public.my_links(int, int),
  public.create_wing(text),
  public.my_wing(),
  public.rotate_wingtag(),
  public.join_wing(uuid, text),
  public.leave_wing(),
  public.wing_members_visible(uuid),
  public.relation_details(uuid)
to authenticated;
