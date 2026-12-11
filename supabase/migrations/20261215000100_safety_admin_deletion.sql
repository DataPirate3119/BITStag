-- BITStag Phase 4: reporting, the admin area, account deletion.
--
-- * Staff powers (admin and moderator) now need a strong login: the session
--   must have passed a second factor (Supabase MFA, JWT claim aal = aal2).
--   Every RLS policy and function that checks is_admin()/is_staff() inherits
--   this, so a stolen password alone cannot reach admin data.
-- * Reports go through file_report() with limits; every new report alerts
--   the admins in their notification feed.
-- * Admin actions are functions that write the audit log.
-- * delete_my_account() removes the account and everything that hangs off it.

-- ---------------------------------------------------------------------------
-- Strong login for staff
-- ---------------------------------------------------------------------------
create or replace function private.session_aal2()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal1') = 'aal2';
$$;
revoke execute on function private.session_aal2() from public, anon, authenticated;

create or replace function private.has_role(p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_aal2() and exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid()) and r.role = p_role
  );
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_aal2() and exists (
    select 1 from public.user_roles r
    where r.user_id = (select auth.uid()) and r.role in ('admin', 'moderator')
  );
$$;

-- For the app: which roles I hold and whether this session passed MFA.
-- Works without MFA so the admin area can ask for the second step.
create or replace function public.my_staff_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r
                       where r.user_id = (select auth.uid())), '[]'::jsonb),
    'aal2', private.session_aal2()
  );
$$;

-- ---------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------
-- Users file reports only through file_report() (limits, alerts).
drop policy if exists "reports: reporter files" on public.reports;
revoke insert on public.reports from authenticated;

create or replace function public.file_report(
  p_kind public.report_target, p_target text, p_reason text, p_impersonation boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_reason text := btrim(coalesce(p_reason, ''));
  v_target text := btrim(coalesce(p_target, ''));
  v_id uuid;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 500 or char_length(v_target) < 1 or char_length(v_target) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_kind = 'user' and v_target = v_me::text then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  -- The target must exist, and a message only by one of its two people.
  if not (case p_kind
      when 'user' then exists (select 1 from public.profiles where id::text = v_target)
      when 'message' then exists (select 1 from public.direct_messages
                                  where id::text = v_target and v_me in (user_a, user_b))
      when 'profile_prompt' then exists (select 1 from public.profile_prompts
                                         where user_id::text = split_part(v_target, ':', 1)
                                           and position::text = split_part(v_target, ':', 2))
      when 'post' then exists (select 1 from public.posts where id::text = v_target)
      when 'wanted_post' then exists (select 1 from public.wanted_posts where id::text = v_target)
      when 'announcement' then exists (select 1 from public.announcements where id::text = v_target)
      when 'board' then exists (select 1 from public.boards where id::text = v_target)
      when 'board_chat_message' then exists (select 1 from public.board_chat_messages where id::text = v_target)
      when 'board_event' then exists (select 1 from public.board_events where id::text = v_target)
      when 'pinned_link' then exists (select 1 from public.pinned_links where id::text = v_target)
      when 'intro_request' then exists (select 1 from public.intro_requests
                                        where id::text = v_target and v_me in (requester_id, target_id))
      else false
    end) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  -- One open report per person per target.
  if exists (select 1 from public.reports
             where reporter_id = v_me and target_kind = p_kind and target_id = v_target and status = 'open') then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  if (select count(*) from public.reports
      where reporter_id = v_me and created_at > now() - interval '24 hours') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  insert into public.reports (reporter_id, target_kind, target_id, is_impersonation, reason)
  values (v_me, p_kind, v_target, coalesce(p_impersonation, false), v_reason)
  returning id into v_id;

  -- Alert every admin (push and email follow in Phase 6).
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'new_report', jsonb_build_object('report_id', v_id, 'kind', p_kind)
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  where r.role = 'admin';
  return jsonb_build_object('ok', true, 'report_id', v_id);
end;
$$;

-- The queue, with a readable name for user targets and reporters.
create or replace function public.admin_reports(p_status text default 'open', p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, target_kind public.report_target, target_id text, target_label text,
  is_impersonation boolean, reason text, status text, created_at timestamptz,
  reporter_id uuid, reporter_name text, open_on_target bigint, resolution_note text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.target_kind, r.target_id,
         case when r.target_kind = 'user' then
           (select p.display_name || coalesce(' (' || p.student_id || ')', '') from public.profiles p where p.id::text = r.target_id)
         end,
         r.is_impersonation, r.reason, r.status, r.created_at,
         r.reporter_id, (select p.display_name from public.profiles p where p.id = r.reporter_id),
         (select count(*) from public.reports x
          where x.target_kind = r.target_kind and x.target_id = r.target_id and x.status = 'open'),
         r.resolution_note
  from public.reports r
  where private.is_staff() and r.status = coalesce(p_status, 'open')
  order by r.created_at
  limit least(greatest(coalesce(p_limit, 50), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

create or replace function public.admin_resolve_report(p_report uuid, p_status text, p_note text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_staff() or p_status not in ('actioned', 'dismissed') then
    return false;
  end if;
  update public.reports
  set status = p_status, resolved_by = (select auth.uid()), resolved_at = now(),
      resolution_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500)
  where id = p_report and status = 'open';
  if not found then
    return false;
  end if;
  perform private.audit('report_' || p_status, 'report', p_report::text);
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: users
-- ---------------------------------------------------------------------------
create or replace function public.admin_find_users(p_query text)
returns table (id uuid, name text, student_id text, email text, status public.account_status,
               id_verification public.id_verification, onboarded boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, p.student_id, u.email::text, p.status, p.id_verification, p.onboarded_at is not null
  from public.profiles p
  join auth.users u on u.id = p.id
  where private.is_admin()
    and char_length(btrim(coalesce(p_query, ''))) >= 2
    and (p.display_name ilike '%' || replace(replace(btrim(p_query), '%', '\%'), '_', '\_') || '%'
         or p.student_id = upper(btrim(p_query))
         or lower(u.email) = lower(btrim(p_query))
         or p.id::text = btrim(p_query))
  order by p.display_name
  limit 25;
$$;

create or replace function public.admin_user(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.display_name, 'student_id', p.student_id, 'email', u.email,
    'status', p.status, 'id_verification', p.id_verification,
    'onboarded_at', p.onboarded_at, 'created_at', p.created_at,
    'roles', coalesce((select jsonb_agg(r.role) from public.user_roles r where r.user_id = p.id), '[]'::jsonb),
    'link_count', (select count(*) from public.links l where p.id in (l.user_a, l.user_b)),
    'open_reports', (select count(*) from public.reports r where r.target_kind = 'user'
                     and r.target_id = p.id::text and r.status = 'open')
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user and private.is_admin();
$$;

create or replace function public.admin_set_user_status(p_user uuid, p_status public.account_status, p_note text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() or p_user = (select auth.uid()) then
    return false;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return false;
  end if;
  update public.profiles set status = p_status where id = p_user and status is distinct from p_status;
  if not found then
    return true;   -- already in that status
  end if;
  perform private.audit('user_status', 'user', p_user::text, null,
                        jsonb_build_object('status', p_status, 'note', left(p_note, 300)));
  return true;
end;
$$;

-- Student IDs can only be changed by the admin. The profile trigger allows a
-- change when this transaction-local marker is set by the function below.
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
     and current_setting('role', true) = 'authenticated'
     and coalesce(current_setting('bitstag.admin_id_change', true), '') <> 'on' then
    raise exception 'Student ID can only be set once' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Give a Student ID to the right person. Whoever held it loses it and goes
-- back to review; the new holder is marked verified.
create or replace function public.admin_reassign_student_id(p_user uuid, p_student_id text, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id text := upper(btrim(coalesce(p_student_id, '')));
  v_regex text := (private.setting('student_id_regex')) #>> '{}';
  v_prev_holder uuid;
  v_old text;
begin
  if not private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if v_regex is not null and v_id !~ v_regex then
    return jsonb_build_object('ok', false, 'error', 'bad_format');
  end if;
  select student_id into v_old from public.profiles where id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  perform set_config('bitstag.admin_id_change', 'on', true);
  select id into v_prev_holder from public.profiles where student_id = v_id and id <> p_user;
  if v_prev_holder is not null then
    update public.profiles set student_id = null, id_verification = 'pending_review' where id = v_prev_holder;
    insert into public.verification_reviews (user_id, submitted_student_id, reason)
    values (v_prev_holder, v_id, 'impersonation_report');
  end if;
  update public.profiles set student_id = v_id, id_verification = 'verified' where id = p_user;
  update public.verification_reviews
  set status = 'approved', resolved_by = (select auth.uid()), resolved_at = now(),
      resolution_note = coalesce(left(p_note, 500), 'Student ID reassigned')
  where user_id = p_user and status = 'open';
  perform set_config('bitstag.admin_id_change', 'off', true);
  perform private.audit('student_id_reassigned', 'user', p_user::text, null,
    jsonb_build_object('from', v_old, 'to', v_id, 'previous_holder', v_prev_holder, 'note', left(p_note, 300)));
  return jsonb_build_object('ok', true, 'previous_holder', v_prev_holder);
end;
$$;

-- Verification queue (from Phase 1): approve marks the ID verified; reject
-- leaves the account flagged so the admin can follow up.
create or replace function public.admin_verification_queue()
returns table (id uuid, user_id uuid, name text, email text, submitted_student_id text, reason text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.user_id, p.display_name, u.email::text, v.submitted_student_id, v.reason, v.created_at
  from public.verification_reviews v
  join public.profiles p on p.id = v.user_id
  join auth.users u on u.id = v.user_id
  where private.is_admin() and v.status = 'open'
  order by v.created_at
  limit 100;
$$;

create or replace function public.admin_resolve_verification(p_review uuid, p_approve boolean, p_note text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not private.is_admin() then
    return false;
  end if;
  update public.verification_reviews
  set status = case when p_approve then 'approved' else 'rejected' end,
      resolved_by = (select auth.uid()), resolved_at = now(), resolution_note = left(p_note, 500)
  where id = p_review and status = 'open'
  returning user_id into v_user;
  if v_user is null then
    return false;
  end if;
  update public.profiles
  set id_verification = case when p_approve then 'verified'::public.id_verification else 'mismatch'::public.id_verification end
  where id = v_user;
  perform private.audit(case when p_approve then 'verification_approved' else 'verification_rejected' end,
                        'user', v_user::text, null, jsonb_build_object('note', left(p_note, 300)));
  return true;
end;
$$;

create or replace function public.admin_set_role(p_user uuid, p_role public.app_role, p_grant boolean)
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
  -- The admin cannot remove their own admin role (no lock-out by accident).
  if not p_grant and p_user = (select auth.uid()) and p_role = 'admin' then
    return false;
  end if;
  if p_grant then
    insert into public.user_roles (user_id, role, granted_by) values (p_user, p_role, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.user_roles where user_id = p_user and role = p_role;
  end if;
  perform private.audit(case when p_grant then 'role_granted' else 'role_revoked' end, 'user', p_user::text, null,
                        jsonb_build_object('role', p_role));
  return true;
end;
$$;

create or replace function public.admin_set_flag(p_key text, p_enabled boolean)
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
  update public.feature_flags set enabled = p_enabled, updated_by = (select auth.uid()) where key = p_key;
  if not found then
    return false;
  end if;
  perform private.audit('flag_set', 'flag', p_key, null, jsonb_build_object('enabled', p_enabled));
  return true;
end;
$$;

-- Delete one piece of reported content. Profile prompts are addressed as
-- "<user id>:<position>".
create or replace function public.admin_delete_content(p_kind public.report_target, p_target text, p_note text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int := 0;
begin
  if not private.is_admin() then
    return false;
  end if;
  case p_kind
    when 'post' then delete from public.posts where id::text = p_target;
    when 'message' then delete from public.direct_messages where id::text = p_target;
    when 'wanted_post' then delete from public.wanted_posts where id::text = p_target;
    when 'announcement' then delete from public.announcements where id::text = p_target;
    when 'board_event' then delete from public.board_events where id::text = p_target;
    when 'board_chat_message' then delete from public.board_chat_messages where id::text = p_target;
    when 'pinned_link' then delete from public.pinned_links where id::text = p_target;
    when 'intro_request' then delete from public.intro_requests where id::text = p_target;
    when 'profile_prompt' then
      delete from public.profile_prompts
      where user_id::text = split_part(p_target, ':', 1) and position::text = split_part(p_target, ':', 2);
    else
      return false;   -- users and boards are suspended, not deleted
  end case;
  get diagnostics n = row_count;
  if n = 0 then
    return false;
  end if;
  perform private.audit('content_deleted', p_kind::text, p_target, null, jsonb_build_object('note', left(p_note, 300)));
  return true;
end;
$$;

create or replace function public.admin_set_board_status(p_board uuid, p_status public.board_status)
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
  update public.boards set status = p_status where id = p_board;
  if not found then
    return false;
  end if;
  perform private.audit('board_status', 'board', p_board::text, p_board, jsonb_build_object('status', p_status));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Delete my account
-- ---------------------------------------------------------------------------
-- Boards where I am the founder or the only coordinator, so they would be
-- left without anyone in charge.
create or replace function public.my_sole_boards()
returns table (id uuid, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name
  from public.board_members m
  join public.boards b on b.id = m.board_id
  where m.user_id = (select auth.uid())
    and m.role in ('founder', 'coordinator')
    and b.status <> 'deleted'
    and not exists (
      select 1 from public.board_members o
      where o.board_id = m.board_id and o.user_id <> m.user_id and o.role in ('founder', 'coordinator'))
  order by b.name;
$$;

-- Removes the account. auth.users cascades to the profile and from there to
-- links, notes, messages, posts, roles, memberships, requests and settings.
-- Photos are removed from storage by the app before this runs.
create or replace function public.delete_my_account(p_leave_boards boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_boards jsonb;
begin
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name)), '[]'::jsonb)
  into v_boards from public.my_sole_boards() b;
  if jsonb_array_length(v_boards) > 0 and not coalesce(p_leave_boards, false) then
    return jsonb_build_object('ok', false, 'error', 'sole_coordinator', 'boards', v_boards);
  end if;
  if jsonb_array_length(v_boards) > 0 then
    insert into public.notifications (user_id, kind, payload)
    select r.user_id, 'board_without_coordinator', jsonb_build_object('boards', v_boards)
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.role = 'admin' and r.user_id <> v_me;
  end if;
  perform private.audit('account_deleted', 'user', v_me::text, null,
                        jsonb_build_object('left_boards', v_boards));
  delete from auth.users where id = v_me;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  public.my_staff_status(), public.file_report(public.report_target, text, text, boolean),
  public.admin_reports(text, int, int), public.admin_resolve_report(uuid, text, text),
  public.admin_find_users(text), public.admin_user(uuid),
  public.admin_set_user_status(uuid, public.account_status, text),
  public.admin_reassign_student_id(uuid, text, text),
  public.admin_verification_queue(), public.admin_resolve_verification(uuid, boolean, text),
  public.admin_set_role(uuid, public.app_role, boolean), public.admin_set_flag(text, boolean),
  public.admin_delete_content(public.report_target, text, text),
  public.admin_set_board_status(uuid, public.board_status),
  public.my_sole_boards(), public.delete_my_account(boolean)
from public, anon;
grant execute on function
  public.my_staff_status(), public.file_report(public.report_target, text, text, boolean),
  public.admin_reports(text, int, int), public.admin_resolve_report(uuid, text, text),
  public.admin_find_users(text), public.admin_user(uuid),
  public.admin_set_user_status(uuid, public.account_status, text),
  public.admin_reassign_student_id(uuid, text, text),
  public.admin_verification_queue(), public.admin_resolve_verification(uuid, boolean, text),
  public.admin_set_role(uuid, public.app_role, boolean), public.admin_set_flag(text, boolean),
  public.admin_delete_content(public.report_target, text, text),
  public.admin_set_board_status(uuid, public.board_status),
  public.my_sole_boards(), public.delete_my_account(boolean)
to authenticated;
