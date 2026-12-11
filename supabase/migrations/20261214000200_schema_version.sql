-- The latest migration applied to this database, so the deployed app can
-- check it is talking to a database with the schema it expects
-- (/api/health). Only a version string: safe to show to anyone.
create or replace function public.schema_version()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return null;
  end if;
  execute 'select max(version) from supabase_migrations.schema_migrations' into v;
  return v;
end;
$$;
revoke execute on function public.schema_version() from public;
grant execute on function public.schema_version() to anon, authenticated;
