-- Repair accounts that exist in auth.users without a profile row.
--
-- People who signed in with Google before the migrations reached a project
-- have an auth user but no profile (the sign-up trigger did not exist yet).
-- The app then could not find their profile, sent them to /login, and the
-- signed-in /login sent them home again: an endless reload. This creates the
-- missing rows now, and gives the app a function to do it on demand.

create or replace function private.create_missing_profile(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  u auth.users;
  v_name text;
begin
  if exists (select 1 from public.profiles where id = p_user) then
    return true;
  end if;
  select * into u from auth.users where id = p_user;
  if not found or not private.email_domain_allowed(u.email) then
    return false;
  end if;
  v_name := coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
    split_part(u.email, '@', 1)
  );
  insert into public.profiles (id, display_name) values (u.id, left(v_name, 80))
  on conflict (id) do nothing;
  insert into public.profile_visibility (user_id) values (u.id)
  on conflict (user_id) do nothing;
  return true;
end;
$$;
revoke execute on function private.create_missing_profile(uuid) from public, anon, authenticated;

-- Called by the app when a signed-in user has no profile row.
create or replace function public.ensure_my_profile()
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and private.create_missing_profile((select auth.uid()));
$$;
revoke execute on function public.ensure_my_profile() from public, anon;
grant execute on function public.ensure_my_profile() to authenticated;

-- Backfill everyone already affected.
select private.create_missing_profile(u.id)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
