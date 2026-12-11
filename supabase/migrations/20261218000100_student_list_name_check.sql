-- Automatic Student ID and name check against the institute student list.
--
-- * The student list (private.student_directory) now also keeps each
--   student's name, so sign-ups are checked on email -> Student ID AND name.
-- * Everyone who matches is verified with no admin step. Only mismatches
--   (wrong ID, name that doesn't match, or not on the list) go to the admin's
--   ID-check queue, and admins get an in-app alert for each.
-- * The admin uploads the list from the admin area (admin_import_students).
--   After every upload, open checks are re-run, so people who signed up before
--   the list was loaded are verified automatically.
-- The list stays in the private schema: never readable through the API.

alter table private.student_directory add column if not exists full_name text
  check (char_length(full_name) <= 120);

alter table public.verification_reviews drop constraint if exists verification_reviews_reason_check;
alter table public.verification_reviews add constraint verification_reviews_reason_check
  check (reason in ('no_directory_entry', 'id_mismatch', 'name_mismatch', 'impersonation_report'));

-- Name comparison that tolerates case, punctuation, initials, extra middle
-- names and word order: two names match when they share at least two words
-- (or the shorter one's only word), or are very similar as a whole.
create or replace function private.name_words(p_name text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct w), '{}')
  from regexp_split_to_table(lower(regexp_replace(coalesce(p_name, ''), '[^[:alpha:][:space:]]', ' ', 'g')), '\s+') w
  where char_length(w) >= 2;
$$;

create or replace function private.names_match(p_a text, p_b text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  a text[] := private.name_words(p_a);
  b text[] := private.name_words(p_b);
  common int;
  need int;
begin
  if cardinality(a) = 0 or cardinality(b) = 0 then
    return false;
  end if;
  select count(*) into common from unnest(a) x where x = any (b);
  need := least(2, cardinality(a), cardinality(b));
  if common >= need then
    return true;
  end if;
  return extensions.similarity(array_to_string(a, ' '), array_to_string(b, ' ')) >= 0.6;
end;
$$;

-- The check itself. p_name is the name typed at onboarding; the Google
-- account name (set by the institute) is tried too.
create or replace function private.verify_student(p_user uuid, p_student_id text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := coalesce((private.setting('id_verification_source')) #>> '{}', 'self_asserted');
  v_email text;
  v_google_name text;
  d private.student_directory;
begin
  if v_source <> 'directory' then
    return jsonb_build_object('status', 'self_asserted');
  end if;

  select lower(u.email), coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
    into v_email, v_google_name
  from auth.users u where u.id = p_user;
  select * into d from private.student_directory where email = v_email;

  if d.email is null then
    -- Not on the list. If the ID belongs to someone else on the list, that
    -- is a mismatch rather than a missing entry.
    if exists (select 1 from private.student_directory where student_id = p_student_id) then
      return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
    end if;
    return jsonb_build_object('status', 'pending_review', 'reason', 'no_directory_entry');
  end if;
  if d.student_id <> p_student_id then
    return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
  end if;
  -- Lists loaded before names were kept have no name: the ID match is enough.
  if d.full_name is not null
     and not private.names_match(d.full_name, p_name)
     and not private.names_match(d.full_name, v_google_name) then
    return jsonb_build_object('status', 'pending_review', 'reason', 'name_mismatch');
  end if;
  return jsonb_build_object('status', 'verified');
end;
$$;

-- Kept for older callers: checks against the profile's current name.
create or replace function private.verify_student_id(p_user uuid, p_student_id text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.verify_student(p_user, p_student_id, (select display_name from public.profiles where id = p_user));
$$;

create or replace function public.complete_onboarding(
  p_display_name text,
  p_student_id text,
  p_branch_code text,
  p_accept_privacy boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles;
  v_name text := btrim(coalesce(p_display_name, ''));
  v_sid text := upper(btrim(coalesce(p_student_id, '')));
  v_regex text := (private.setting('student_id_regex')) #>> '{}';
  v_check jsonb;
  v_status public.id_verification;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  select * into v_profile from public.profiles where id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_profile');
  end if;
  if v_profile.onboarded_at is not null then
    return jsonb_build_object('ok', false, 'error', 'already_onboarded');
  end if;
  if not coalesce(p_accept_privacy, false) then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
  end if;
  if char_length(v_name) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'error', 'name_invalid');
  end if;
  if v_sid !~ v_regex then
    return jsonb_build_object('ok', false, 'error', 'student_id_invalid');
  end if;
  if not exists (select 1 from public.branches where code = p_branch_code) then
    return jsonb_build_object('ok', false, 'error', 'branch_invalid');
  end if;

  -- A Student ID can belong to one account only. If it is taken, the admin is
  -- told (possible impersonation) and the person is asked to report it.
  if v_profile.student_id is distinct from v_sid
     and exists (select 1 from public.profiles where student_id = v_sid and id <> v_uid) then
    insert into public.verification_reviews (user_id, submitted_student_id, reason)
    values (v_uid, v_sid, 'impersonation_report');
    return jsonb_build_object('ok', false, 'error', 'student_id_taken');
  end if;

  v_check := private.verify_student(v_uid, v_sid, v_name);
  v_status := (v_check ->> 'status')::public.id_verification;
  if v_status = 'pending_review' then
    insert into public.verification_reviews (user_id, submitted_student_id, reason)
    values (v_uid, v_sid, v_check ->> 'reason');
  end if;

  update public.profiles set
    display_name = v_name,
    student_id = v_sid,
    branch_code = p_branch_code,
    id_verification = v_status,
    consent_at = now(),
    onboarded_at = now()
  where id = v_uid;

  return jsonb_build_object('ok', true, 'verification', v_status);
end;
$$;

-- Every new ID-check case alerts the admins in the app (push comes with
-- Phase 6). Matches never create a case, so admins only hear about mismatches.
create or replace function private.alert_admins_of_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'id_check_needed', jsonb_build_object('review_id', new.id, 'reason', new.reason)
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  where r.role = 'admin' and r.user_id <> new.user_id;
  return new;
end;
$$;
drop trigger if exists verification_reviews_alert on public.verification_reviews;
create trigger verification_reviews_alert after insert on public.verification_reviews
  for each row execute function private.alert_admins_of_review();

-- Re-run every open list-based check. Matches are verified and their case
-- closed automatically; the rest stay open with an up-to-date reason.
-- Impersonation reports always stay with the admin.
create or replace function private.recheck_open_verifications()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_check jsonb;
  v_verified int := 0;
  v_open int := 0;
begin
  for r in
    select v.id, v.user_id, p.student_id, p.display_name
    from public.verification_reviews v
    join public.profiles p on p.id = v.user_id
    where v.status = 'open' and v.reason <> 'impersonation_report'
      and p.student_id is not null
      and v.submitted_student_id = p.student_id
  loop
    v_check := private.verify_student(r.user_id, r.student_id, r.display_name);
    if v_check ->> 'status' = 'verified' then
      update public.verification_reviews
      set status = 'approved', resolved_at = now(), resolution_note = 'Matched the student list automatically'
      where id = r.id;
      update public.profiles set id_verification = 'verified' where id = r.user_id;
      v_verified := v_verified + 1;
    else
      update public.verification_reviews set reason = coalesce(v_check ->> 'reason', reason) where id = r.id;
      v_open := v_open + 1;
    end if;
  end loop;
  return jsonb_build_object('verified', v_verified, 'still_open', v_open);
end;
$$;

-- Admin upload of the student list: rows of {student_id, name, email}.
-- Upserts by email, skips invalid rows and rows whose Student ID is already
-- on the list under another email, then re-runs open checks. Returns counts
-- only.
create or replace function public.admin_import_students(p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_regex text := (private.setting('student_id_regex')) #>> '{}';
  v_valid int;
  v_saved int;
  v_recheck jsonb;
begin
  if not private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'too_many_rows');
  end if;

  select count(distinct lower(btrim(x ->> 'email'))) into v_valid
  from jsonb_array_elements(p_rows) x
  where lower(btrim(x ->> 'email')) ~ '^f20[0-9]{2}[0-9]{4}@pilani\.bits-pilani\.ac\.in$'
    and upper(btrim(x ->> 'student_id')) ~ v_regex;

  with incoming as (
    select distinct on (lower(btrim(x ->> 'email')))
           lower(btrim(x ->> 'email')) as email, upper(btrim(x ->> 'student_id')) as student_id,
           nullif(left(regexp_replace(btrim(coalesce(x ->> 'name', '')), '\s+', ' ', 'g'), 120), '') as full_name
    from jsonb_array_elements(p_rows) x
    where lower(btrim(x ->> 'email')) ~ '^f20[0-9]{2}[0-9]{4}@pilani\.bits-pilani\.ac\.in$'
      and upper(btrim(x ->> 'student_id')) ~ v_regex
    order by lower(btrim(x ->> 'email'))
  ), unique_ids as (
    select i.* from incoming i
    where (select count(*) from incoming j where j.student_id = i.student_id) = 1
      and not exists (select 1 from private.student_directory d where d.student_id = i.student_id and d.email <> i.email)
  )
  insert into private.student_directory (email, student_id, full_name, batch)
  select email, student_id, full_name, substr(student_id, 1, 4)::smallint from unique_ids
  on conflict (email) do update
    set student_id = excluded.student_id, full_name = excluded.full_name, batch = excluded.batch, imported_at = now();
  get diagnostics v_saved = row_count;

  v_recheck := private.recheck_open_verifications();
  perform private.audit('student_list_imported', 'student_directory', null, null,
                        jsonb_build_object('rows', jsonb_array_length(p_rows), 'saved', v_saved));
  return jsonb_build_object('ok', true, 'received', jsonb_array_length(p_rows), 'valid', v_valid,
                            'saved', v_saved, 'skipped', jsonb_array_length(p_rows) - v_saved,
                            'on_list', (select count(*) from private.student_directory),
                            'auto_verified', v_recheck -> 'verified', 'still_open', v_recheck -> 'still_open');
end;
$$;

-- The ID-check queue shows the admin what the list says for the submitted ID.
drop function if exists public.admin_verification_queue();
create function public.admin_verification_queue()
returns table (id uuid, user_id uuid, name text, email text, submitted_student_id text, reason text,
               created_at timestamptz, list_name text, list_student_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.user_id, p.display_name, u.email::text, v.submitted_student_id, v.reason, v.created_at,
         coalesce(de.full_name, di.full_name), de.student_id
  from public.verification_reviews v
  join public.profiles p on p.id = v.user_id
  join auth.users u on u.id = v.user_id
  left join private.student_directory de on de.email = lower(u.email)
  left join private.student_directory di on di.student_id = v.submitted_student_id and de.email is null
  where private.is_admin() and v.status = 'open'
  order by v.created_at
  limit 100;
$$;

create or replace function public.admin_student_list_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_admin() then jsonb_build_object(
    'on_list', (select count(*) from private.student_directory),
    'with_names', (select count(*) from private.student_directory where full_name is not null),
    'last_import', (select max(imported_at) from private.student_directory),
    'open_checks', (select count(*) from public.verification_reviews where status = 'open')
  ) end;
$$;

revoke execute on function
  private.name_words(text), private.names_match(text, text),
  private.verify_student(uuid, text, text), private.verify_student_id(uuid, text),
  private.alert_admins_of_review(), private.recheck_open_verifications()
from public, anon, authenticated;
revoke execute on function
  public.admin_import_students(jsonb), public.admin_verification_queue(), public.admin_student_list_status()
from public, anon;
grant execute on function
  public.admin_import_students(jsonb), public.admin_verification_queue(), public.admin_student_list_status()
to authenticated;
