-- BITStag Phase 2: the visibility engine, masked profile reads and search.
--
-- Other people's profiles are ONLY read through get_profile() and
-- search_profiles(). Both decide, per field, whether the viewer may see it
-- (self, linked, everyone) and never return a hidden value. Search only
-- matches on fields the viewer could see, so searching a linked-only field
-- cannot reveal who has it.

create extension if not exists pg_trgm with schema extensions;
create index profiles_name_trgm on public.profiles using gin (display_name extensions.gin_trgm_ops);
create index profile_tags_tag_trgm on public.profile_tags using gin (tag extensions.gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- Relationship and field rules
-- ---------------------------------------------------------------------------

-- 'self' | 'linked' | 'stranger' | 'blocked' (either direction).
create or replace function private.relation_to(p_viewer uuid, p_target uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_viewer = p_target then 'self'
    when private.is_blocked_between(p_viewer, p_target) then 'blocked'
    when private.are_linked(p_viewer, p_target) then 'linked'
    else 'stranger'
  end;
$$;

create or replace function private.field_visible(p_relation text, p_visibility public.visibility)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_relation = 'self'
      or (p_relation in ('linked', 'stranger') and (p_visibility = 'public' or p_relation = 'linked'));
$$;

-- Only signed-in, onboarded, non-suspended people can look at others.
create or replace function private.viewer_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.onboarded_at is not null and p.status <> 'suspended'
  );
$$;

-- Profiles that can appear to others at all.
create or replace function private.profile_listed(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_target and p.onboarded_at is not null and p.status <> 'suspended'
  );
$$;

revoke execute on function private.relation_to(uuid, uuid), private.field_visible(text, public.visibility),
  private.viewer_ok(), private.profile_listed(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- get_profile: one person's profile, masked for the caller. Null when the
-- caller may not see it (blocked, suspended, not onboarded, unknown).
-- ---------------------------------------------------------------------------
create or replace function public.get_profile(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := (select auth.uid());
  p public.profiles;
  v public.profile_visibility;
  rel text;
  see_birthday boolean;
begin
  if v_viewer is null or not private.viewer_ok() then
    return null;
  end if;
  select * into p from public.profiles where id = p_user;
  if not found then return null; end if;
  rel := private.relation_to(v_viewer, p_user);
  if rel = 'blocked' then return null; end if;
  if rel <> 'self' and not private.profile_listed(p_user) then return null; end if;
  select * into v from public.profile_visibility where user_id = p_user;
  see_birthday := private.field_visible(rel, v.birthday);

  return jsonb_build_object(
    'id', p.id,
    'relation', rel,
    'verified', p.id_verification = 'verified',
    'name', case when private.field_visible(rel, v.name) then p.display_name end,
    'student_id', case when private.field_visible(rel, v.student_id) then p.student_id end,
    'photo_path', case when private.field_visible(rel, v.photo) then p.photo_path end,
    'branch', case when private.field_visible(rel, v.branch) and p.branch_code is not null then
      (select jsonb_build_object('code', b.code, 'name', b.name) from public.branches b where b.code = p.branch_code) end,
    'hostel', case when private.field_visible(rel, v.hostel) and p.hostel_id is not null then
      (select jsonb_build_object('id', h.id, 'name', h.name) from public.hostels h where h.id = p.hostel_id) end,
    'room_number', case when private.field_visible(rel, v.room_number) then p.room_number end,
    'cgpa', case when private.field_visible(rel, v.cgpa) then p.cgpa end,
    'hometown', case when private.field_visible(rel, v.hometown) then p.hometown end,
    -- Others only ever get day and month; the year stays private.
    'birthday', case
      when p.birthday is null or not see_birthday then null
      when rel = 'self' then to_jsonb(p.birthday)
      else jsonb_build_object('day', extract(day from p.birthday)::int, 'month', extract(month from p.birthday)::int)
    end,
    'clubs', case when private.field_visible(rel, v.clubs) then coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name) order by b.name)
      from public.profile_affiliations a join public.boards b on b.id = a.board_id
      where a.user_id = p.id and b.type = 'club' and b.status <> 'deleted'), '[]'::jsonb) end,
    'departments', case when private.field_visible(rel, v.departments) then coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'short_name', b.short_name) order by b.name)
      from public.profile_affiliations a join public.boards b on b.id = a.board_id
      where a.user_id = p.id and b.type = 'department' and b.status <> 'deleted'), '[]'::jsonb) end,
    'sports', case when private.field_visible(rel, v.sports) then coalesce((
      select jsonb_agg(t.tag order by t.created_at) from public.profile_tags t
      where t.user_id = p.id and t.kind = 'sport'), '[]'::jsonb) end,
    'hobbies', case when private.field_visible(rel, v.hobbies) then coalesce((
      select jsonb_agg(t.tag order by t.created_at) from public.profile_tags t
      where t.user_id = p.id and t.kind = 'hobby'), '[]'::jsonb) end,
    'open_to', case when private.field_visible(rel, v.open_to) then coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label) order by c.sort_order)
      from public.profile_open_to o join public.open_to_chips c on c.id = o.chip_id
      where o.user_id = p.id), '[]'::jsonb) end,
    'ask_me_about', case when private.field_visible(rel, v.ask_me_about) then coalesce((
      select jsonb_agg(pp.body order by pp.position) from public.profile_prompts pp
      where pp.user_id = p.id), '[]'::jsonb) end,
    'wing', case when private.field_visible(rel, v.wing) then (
      select jsonb_build_object('id', w.id, 'name', w.name)
      from public.wing_members m join public.wings w on w.id = m.wing_id
      where m.user_id = p.id) end
  );
end;
$$;
revoke execute on function public.get_profile(uuid) from public, anon;
grant execute on function public.get_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- search_profiles: free text plus optional filters. Every condition checks
-- the field's visibility for this viewer before matching on it, and every
-- returned value is masked the same way.
-- ---------------------------------------------------------------------------
create or replace function public.search_profiles(
  p_query text default null,
  p_branch text default null,
  p_hostel text default null,
  p_board uuid default null,
  p_chip text default null,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id uuid,
  name text,
  photo_path text,
  branch_code text,
  branch_name text,
  hostel_name text,
  verified boolean,
  relation text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := (select auth.uid());
  q text := nullif(btrim(coalesce(p_query, '')), '');
  esc text;
  pat text;
begin
  if v_viewer is null or not private.viewer_ok() then
    return;
  end if;
  if q is not null and char_length(q) < 2 then
    return;
  end if;
  if q is null and p_branch is null and p_hostel is null and p_board is null and p_chip is null then
    return;
  end if;
  -- Escape LIKE wildcards so a query is matched literally.
  esc := replace(replace(replace(left(coalesce(q, ''), 60), '\', '\\'), '%', '\%'), '_', '\_');
  pat := '%' || esc || '%';

  return query
  with base as (
    select
      pr.id as uid, pr.display_name, pr.student_id as sid, pr.photo_path as photo, pr.branch_code as branch,
      pr.hostel_id as hostel, pr.hometown as town, pr.id_verification,
      vi.name as v_name, vi.student_id as v_sid, vi.photo as v_photo, vi.branch as v_branch,
      vi.hostel as v_hostel, vi.hometown as v_town, vi.hobbies as v_hobbies, vi.sports as v_sports,
      vi.clubs as v_clubs, vi.departments as v_depts, vi.open_to as v_open_to,
      private.relation_to(v_viewer, pr.id) as rel
    from public.profiles pr
    join public.profile_visibility vi on vi.user_id = pr.id
    where pr.onboarded_at is not null
      and pr.status <> 'suspended'
      and pr.id <> v_viewer
  ),
  visible as (
    select * from base where base.rel <> 'blocked'
  ),
  matched as (
    select s.*,
      (q is not null and private.field_visible(s.rel, s.v_name) and s.display_name ilike pat) as name_hit
    from visible s
    where
      (q is null or (
           (private.field_visible(s.rel, s.v_name) and s.display_name ilike pat)
        or (private.field_visible(s.rel, s.v_sid) and s.sid ilike esc || '%' and char_length(q) >= 4)
        or (private.field_visible(s.rel, s.v_town) and s.town ilike pat)
        or (private.field_visible(s.rel, s.v_hobbies) and exists (
              select 1 from public.profile_tags t where t.user_id = s.uid and t.kind = 'hobby' and t.tag ilike pat))
        or (private.field_visible(s.rel, s.v_sports) and exists (
              select 1 from public.profile_tags t where t.user_id = s.uid and t.kind = 'sport' and t.tag ilike pat))
        or exists (
              select 1 from public.profile_affiliations a join public.boards b on b.id = a.board_id
              where a.user_id = s.uid
                and (b.name ilike pat or b.short_name ilike pat)
                and ((b.type = 'club' and private.field_visible(s.rel, s.v_clubs))
                  or (b.type = 'department' and private.field_visible(s.rel, s.v_depts))))
      ))
      and (p_branch is null or (s.branch = p_branch and private.field_visible(s.rel, s.v_branch)))
      and (p_hostel is null or (s.hostel = p_hostel and private.field_visible(s.rel, s.v_hostel)))
      and (p_board is null or exists (
            select 1 from public.profile_affiliations a join public.boards b on b.id = a.board_id
            where a.user_id = s.uid and a.board_id = p_board
              and ((b.type = 'club' and private.field_visible(s.rel, s.v_clubs))
                or (b.type = 'department' and private.field_visible(s.rel, s.v_depts)))))
      and (p_chip is null or (private.field_visible(s.rel, s.v_open_to) and exists (
            select 1 from public.profile_open_to o where o.user_id = s.uid and o.chip_id = p_chip)))
  )
  select
    m.uid,
    case when private.field_visible(m.rel, m.v_name) then m.display_name end,
    case when private.field_visible(m.rel, m.v_photo) then m.photo end,
    case when private.field_visible(m.rel, m.v_branch) then m.branch end,
    case when private.field_visible(m.rel, m.v_branch) then (select b.name from public.branches b where b.code = m.branch) end,
    case when private.field_visible(m.rel, m.v_hostel) then (select h.name from public.hostels h where h.id = m.hostel) end,
    m.id_verification = 'verified',
    m.rel
  from matched m
  order by
    m.name_hit desc,
    (m.rel = 'linked') desc,
    case when private.field_visible(m.rel, m.v_name) then lower(m.display_name) end nulls last,
    m.uid
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke execute on function public.search_profiles(text, text, text, uuid, text, int, int) from public, anon;
grant execute on function public.search_profiles(text, text, text, uuid, text, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Photos: a viewer may read someone's avatar file only when get_profile would
-- show them that photo. The app turns that into a short-lived signed URL.
-- ---------------------------------------------------------------------------
create or replace function private.can_view_avatar_folder(p_folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_target uuid;
  v_viewer uuid := (select auth.uid());
  rel text;
begin
  begin
    v_target := p_folder::uuid;
  exception when invalid_text_representation then
    return false;
  end;
  if v_viewer is null then return false; end if;
  if v_viewer = v_target then return true; end if;
  if not private.viewer_ok() or not private.profile_listed(v_target) then return false; end if;
  rel := private.relation_to(v_viewer, v_target);
  return private.field_visible(rel, (select photo from public.profile_visibility where user_id = v_target))
     and exists (select 1 from public.profiles where id = v_target and photo_path like p_folder || '/%');
end;
$$;
revoke execute on function private.can_view_avatar_folder(text) from public, anon;
grant execute on function private.can_view_avatar_folder(text) to authenticated;

create policy "avatars: visible photos readable" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and private.can_view_avatar_folder((storage.foldername(name))[1]));
