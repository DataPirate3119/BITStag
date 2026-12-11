-- BITStag Phase 8: fixes from the pre-pilot security review.

-- ---------------------------------------------------------------------------
-- 1. A profile photo must be a file in the person's own avatars folder (the
--    app checked this; the API did not).
-- ---------------------------------------------------------------------------
create or replace function private.check_photo_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.photo_path is not null and new.photo_path !~ ('^' || new.id::text || '/[a-z0-9-]+\.webp$') then
    raise exception 'The photo must be in your own folder' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_photo_path() from public, anon, authenticated;
drop trigger if exists profiles_photo_path on public.profiles;
create trigger profiles_photo_path before insert or update of photo_path on public.profiles
  for each row execute function private.check_photo_path();

-- ---------------------------------------------------------------------------
-- 2. The name people show must match the student list. A matching Google
--    account name no longer lets any display name through, and renaming a
--    verified profile is checked again: a name that doesn't match goes back
--    to the admin, and the verified mark is removed until it's approved.
-- ---------------------------------------------------------------------------
create or replace function private.verify_student(p_user uuid, p_student_id text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := coalesce((private.setting('id_verification_source')) #>> '{}', 'self_asserted');
  v_email text;
  d private.student_directory;
begin
  if v_source <> 'directory' then
    return jsonb_build_object('status', 'self_asserted');
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = p_user;
  select * into d from private.student_directory where email = v_email;

  if d.email is null then
    if exists (select 1 from private.student_directory where student_id = p_student_id) then
      return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
    end if;
    return jsonb_build_object('status', 'pending_review', 'reason', 'no_directory_entry');
  end if;
  if d.student_id <> p_student_id then
    return jsonb_build_object('status', 'pending_review', 'reason', 'id_mismatch');
  end if;
  -- Lists loaded before names were kept have no name: the ID match is enough.
  if d.full_name is not null and not private.names_match(d.full_name, p_name) then
    return jsonb_build_object('status', 'pending_review', 'reason', 'name_mismatch');
  end if;
  return jsonb_build_object('status', 'verified');
end;
$$;
revoke execute on function private.verify_student(uuid, text, text) from public, anon, authenticated;

create or replace function private.recheck_name_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check jsonb;
begin
  if new.display_name is distinct from old.display_name
     and old.id_verification = 'verified'
     and new.student_id is not null
     and current_setting('role', true) = 'authenticated' then
    v_check := private.verify_student(new.id, new.student_id, new.display_name);
    if v_check ->> 'status' = 'pending_review' then
      new.id_verification := 'pending_review';
      insert into public.verification_reviews (user_id, submitted_student_id, reason)
      values (new.id, new.student_id, coalesce(v_check ->> 'reason', 'name_mismatch'));
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.recheck_name_change() from public, anon, authenticated;
drop trigger if exists profiles_recheck_name on public.profiles;
create trigger profiles_recheck_name before update of display_name on public.profiles
  for each row execute function private.recheck_name_change();

-- ---------------------------------------------------------------------------
-- 3. Push subscriptions may only point at the browsers' push services, so
--    the push function can't be used to send requests to other servers.
-- ---------------------------------------------------------------------------
create or replace function private.check_push_endpoint()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/' then
    raise exception 'Not a browser push service address' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.check_push_endpoint() from public, anon, authenticated;
drop trigger if exists push_subscriptions_endpoint on public.push_subscriptions;
create trigger push_subscriptions_endpoint before insert or update of endpoint on public.push_subscriptions
  for each row execute function private.check_push_endpoint();
delete from public.push_subscriptions
where endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/';
