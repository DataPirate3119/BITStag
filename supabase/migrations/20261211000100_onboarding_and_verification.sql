-- BITStag Phase 1: onboarding, the Student ID verification adapter, gentle
-- profile nudges and a basic word filter for user-written profile text.

-- ---------------------------------------------------------------------------
-- Verification adapter.
-- app_settings.id_verification_source chooses how a Student ID is checked:
--   'directory'     : match against private.student_directory (email -> ID),
--                     loaded by scripts/import-student-directory.mts. A match
--                     is verified; anything else goes to admin review (never
--                     rejected).
--   'self_asserted' : no check; the ID is shown as unverified.
-- New sources (for example an institute API) are added as new branches here.
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
  ('id_verification_source', '"directory"', 'How Student IDs are verified: directory or self_asserted')
on conflict (key) do nothing;

create or replace function private.verify_student_id(p_user uuid, p_student_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := coalesce((private.setting('id_verification_source')) #>> '{}', 'self_asserted');
  v_email text;
  v_expected text;
  v_id_owner_email text;
begin
  if v_source <> 'directory' then
    return jsonb_build_object('status', 'self_asserted');
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = p_user;
  select d.student_id into v_expected from private.student_directory d where d.email = v_email;

  if v_expected is not null and v_expected = p_student_id then
    return jsonb_build_object('status', 'verified');
  end if;

  if v_expected is not null then
    return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
  end if;

  -- No directory entry for this email. If the ID belongs to someone else's
  -- email in the directory, that is a mismatch too.
  select d.email into v_id_owner_email from private.student_directory d where d.student_id = p_student_id;
  if v_id_owner_email is not null then
    return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
  end if;
  return jsonb_build_object('status', 'pending_review', 'reason', 'no_directory_entry');
end;
$$;
revoke execute on function private.verify_student_id(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- complete_onboarding: the one call the onboarding screen makes.
-- Returns {"ok": true, "verification": "..."} or {"ok": false, "error": "..."}.
-- Expected problems come back as error codes so the screen can explain them;
-- they are not exceptions.
-- ---------------------------------------------------------------------------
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

  v_check := private.verify_student_id(v_uid, v_sid);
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
revoke execute on function public.complete_onboarding(text, text, text, boolean) from public, anon;
grant execute on function public.complete_onboarding(text, text, text, boolean) to authenticated;

-- Onboarding sets the Student ID; after that nobody changes it from the
-- client. Close the direct column grants that Phase 0 left open for it, and
-- for the onboarding timestamps.
revoke update (student_id, consent_at, onboarded_at) on public.profiles from authenticated;

-- ---------------------------------------------------------------------------
-- Gentle nudges: at most one a day, never for something dismissed.
-- ---------------------------------------------------------------------------
create or replace function public.next_profile_nudge()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.profiles;
  v_key text;
  v_candidates text[] := array[]::text[];
begin
  if v_uid is null then return null; end if;
  select * into v_p from public.profiles where id = v_uid;
  if v_p.onboarded_at is null then return null; end if;
  if exists (select 1 from public.profile_nudges
             where user_id = v_uid and last_shown_at > now() - interval '20 hours') then
    return null;
  end if;

  if v_p.photo_path is null then v_candidates := array_append(v_candidates, 'photo'); end if;
  if v_p.hostel_id is null then v_candidates := array_append(v_candidates, 'hostel'); end if;
  if not exists (select 1 from public.profile_affiliations where user_id = v_uid) then
    v_candidates := array_append(v_candidates, 'clubs');
  end if;
  if not exists (select 1 from public.profile_open_to where user_id = v_uid) then
    v_candidates := array_append(v_candidates, 'open_to');
  end if;
  if not exists (select 1 from public.profile_prompts where user_id = v_uid) then
    v_candidates := array_append(v_candidates, 'ask_me_about');
  end if;
  if not exists (select 1 from public.profile_tags where user_id = v_uid and kind = 'hobby') then
    v_candidates := array_append(v_candidates, 'hobbies');
  end if;

  select c into v_key
  from unnest(v_candidates) with ordinality as t(c, ord)
  where not exists (select 1 from public.profile_nudges n
                    where n.user_id = v_uid and n.nudge_key = t.c and n.dismissed_at is not null)
  order by ord
  limit 1;

  if v_key is not null then
    insert into public.profile_nudges (user_id, nudge_key, last_shown_at)
    values (v_uid, v_key, now())
    on conflict (user_id, nudge_key) do update set last_shown_at = excluded.last_shown_at;
  end if;
  return v_key;
end;
$$;
revoke execute on function public.next_profile_nudge() from public, anon;
grant execute on function public.next_profile_nudge() to authenticated;

-- ---------------------------------------------------------------------------
-- Basic word filter for ask-me-about prompts and hobby/sport tags.
-- Deliberately small: it catches the obvious, and reports catch the rest.
-- The admin can add words to private.blocked_words without a code change.
-- ---------------------------------------------------------------------------
create table private.blocked_words (
  word text primary key check (word = lower(word) and word ~ '^[a-z]+$')
);
alter table private.blocked_words enable row level security;

insert into private.blocked_words (word) values
  ('fuck'), ('fucker'), ('fucking'), ('motherfucker'), ('shit'), ('bitch'), ('bastard'),
  ('cunt'), ('pussy'), ('asshole'), ('slut'), ('whore'), ('retard'), ('faggot'),
  ('nigger'), ('nigga'),
  ('madarchod'), ('behenchod'), ('bhenchod'), ('bsdk'), ('bhosdike'), ('bhosdi'),
  ('chutiya'), ('chutiye'), ('gandu'), ('randi'), ('lund'), ('lauda'), ('loda'), ('harami');

create or replace function private.contains_blocked_word(p_text text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Lower-case, fold common look-alike characters, split into words.
  select exists (
    select 1
    from regexp_split_to_table(
           translate(lower(coalesce(p_text, '')), '@$013457!', 'asoieasti'),
           '[^a-z]+') as w(word)
    join private.blocked_words b on b.word = w.word
  );
$$;
revoke execute on function private.contains_blocked_word(text) from public, anon, authenticated;

create or replace function private.filter_profile_text()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.contains_blocked_word(coalesce(to_jsonb(new) ->> 'body', to_jsonb(new) ->> 'tag')) then
    raise exception 'Please keep it friendly: that text includes a word we do not allow' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function private.filter_profile_text() from public, anon, authenticated;
create trigger profile_prompts_filter before insert or update of body on public.profile_prompts
  for each row execute function private.filter_profile_text();
create trigger profile_tags_filter before insert or update of tag on public.profile_tags
  for each row execute function private.filter_profile_text();
