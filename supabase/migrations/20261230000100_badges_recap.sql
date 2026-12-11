-- BITStag Phase 17: private badges and milestones, and the year-in-links recap.
--
-- Badges are computed in the database from the link graph, are private by
-- default, and show on a profile only if their holder switches them on. There
-- is no leaderboard and no way to list other people's badges.
-- The recap is built by a scheduled job on the academic-year end (31 May by
-- default, app_settings academic_year_end), holds counts only, and is
-- readable by its owner alone.

insert into public.feature_flags (key, enabled, description) values
  ('badges', true, 'Private badges and milestones'),
  ('link_recap', true, 'Year-in-links recap')
on conflict (key) do nothing;

insert into public.badges (id, name, description) values
  ('first_link', 'First link', 'Made your first link'),
  ('ten_links', '10 links', 'Linked with 10 people'),
  ('fifty_links', '50 links', 'Linked with 50 people'),
  ('hundred_links', '100 links', 'Linked with 100 people')
on conflict (id) do nothing;
update public.badges set description = 'Linked with members of 5 different clubs' where id = 'club_crossover';

-- ---------------------------------------------------------------------------
-- Badges
-- ---------------------------------------------------------------------------
-- Counts over the person's links (active people only).
create or replace function private.badge_stats(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with friends as (
    select case when l.user_a = p_user then l.user_b else l.user_a end as id
    from public.links l
    where p_user in (l.user_a, l.user_b)
  ), live as (
    select p.id, p.branch_code, p.hostel_id from friends f join public.profiles p on p.id = f.id where p.status = 'active'
  )
  select jsonb_build_object(
    'links', (select count(*) from live),
    'branches', (select count(distinct branch_code) from live),
    'hostels', (select count(distinct hostel_id) from live),
    'hostels_total', (select count(*) from public.hostels),
    'clubs', (select count(distinct a.board_id) from live
              join public.profile_affiliations a on a.user_id = live.id
              join public.boards b on b.id = a.board_id
              where b.type = 'club' and b.status <> 'deleted')
  );
$$;

create or replace function private.award_badges(p_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s jsonb;
begin
  if not private.flag_enabled('badges') then
    return;
  end if;
  s := private.badge_stats(p_user);
  insert into public.user_badges (user_id, badge_id)
  select p_user, b.id from public.badges b
  where case b.id
      when 'first_link' then (s ->> 'links')::int >= 1
      when 'ten_links' then (s ->> 'links')::int >= 10
      when 'fifty_links' then (s ->> 'links')::int >= 50
      when 'hundred_links' then (s ->> 'links')::int >= 100
      when 'cross_branch_connector' then (s ->> 'branches')::int >= 5
      when 'hostel_hopper' then (s ->> 'hostels')::int >= (s ->> 'hostels_total')::int and (s ->> 'hostels_total')::int > 0
      when 'club_crossover' then (s ->> 'clubs')::int >= 5
      else false
    end
  on conflict (user_id, badge_id) do nothing;
end;
$$;

-- New links can earn badges straight away for both people.
create or replace function private.on_link_award()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_badges(new.user_a);
  perform private.award_badges(new.user_b);
  return null;
end;
$$;
drop trigger if exists links_award_badges on public.links;
create trigger links_award_badges after insert on public.links
  for each row execute function private.on_link_award();

-- Daily catch-up for changes that don't come from a new link (a friend joins
-- a club, fills in a branch).
create or replace function private.award_all_badges()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  u uuid;
  n integer := 0;
begin
  for u in select distinct x from (select user_a as x from public.links union select user_b from public.links) t loop
    perform private.award_badges(u);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- My badges: earned ones with their switch, and the rest with my progress.
create or replace function public.my_badges()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('badges')) then null else jsonb_build_object(
    'stats', private.badge_stats((select auth.uid())),
    'badges', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'name', b.name, 'description', b.description,
        'earned_at', ub.earned_at, 'shown', coalesce(ub.shown, false))
      order by ub.earned_at nulls last, b.id), '[]'::jsonb)
      from public.badges b
      left join public.user_badges ub on ub.badge_id = b.id and ub.user_id = (select auth.uid()))
  ) end;
$$;

-- Badges someone chose to show, for people who can see their profile.
create or replace function public.profile_badges(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('badges'))
                or (p_user <> (select auth.uid())
                    and (not private.profile_listed(p_user) or private.is_blocked_between(p_user, (select auth.uid()))))
    then '[]'::jsonb else
    coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'description', b.description) order by ub.earned_at)
              from public.user_badges ub join public.badges b on b.id = ub.badge_id
              where ub.user_id = p_user and ub.shown), '[]'::jsonb) end;
$$;

-- ---------------------------------------------------------------------------
-- Year-in-links recap
-- ---------------------------------------------------------------------------
-- Build every recap for the academic year ending p_end, counting up to
-- p_upto (default p_end; both inclusive, campus time). A recap built before
-- the year end is marked partial. Counts only: no names, no other ids.
create or replace function private.build_recaps(p_end date, p_upto date default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := ((p_end - interval '1 year' + interval '1 day')::date)::timestamp at time zone 'Asia/Kolkata';
  v_upto date := least(coalesce(p_upto, p_end), p_end);
  v_to timestamptz := ((v_upto + 1)::timestamp) at time zone 'Asia/Kolkata';
  v_year smallint := extract(year from p_end)::smallint;
  n integer;
begin
  with year_links as (
    select l.id, l.user_a as me, l.user_b as other from public.links l where l.created_at >= v_from and l.created_at < v_to
    union all
    select l.id, l.user_b, l.user_a from public.links l where l.created_at >= v_from and l.created_at < v_to
  ), per_user as (
    select y.me,
           count(*) as links,
           count(distinct p.branch_code) filter (where p.status = 'active') as branches,
           count(distinct p.hostel_id) filter (where p.status = 'active') as hostels
    from year_links y join public.profiles p on p.id = y.other
    group by y.me
  ), tags as (
    select distinct on (y.me) y.me, n.tag
    from year_links y join public.link_notes n on n.link_id = y.id and n.author_id = y.me
    where n.tag is not null
    group by y.me, n.tag
    order by y.me, count(*) desc, n.tag
  ), intros as (
    select u.me, count(distinct u.request_id) as made
    from (
      select r.requester_id as me, r.id as request_id from public.intro_requests r
      where r.status = 'accepted' and r.decided_at >= v_from and r.decided_at < v_to
      union all
      select r.target_id, r.id from public.intro_requests r
      where r.status = 'accepted' and r.decided_at >= v_from and r.decided_at < v_to
      union all
      select h.intermediary_id, r.id from public.intro_requests r join public.intro_hops h on h.request_id = r.id
      where r.status = 'accepted' and r.decided_at >= v_from and r.decided_at < v_to and h.status = 'passed'
    ) u group by u.me
  ), upserted as (
    insert into public.link_recaps (user_id, year, summary)
    select pu.me, v_year, jsonb_build_object(
      'from', (p_end - interval '1 year' + interval '1 day')::date, 'to', v_upto, 'partial', v_upto < p_end,
      'links', pu.links, 'branches', pu.branches, 'hostels', pu.hostels,
      'top_tag', t.tag, 'intros', coalesce(i.made, 0))
    from per_user pu
    join public.profiles me on me.id = pu.me and me.status = 'active'
    left join tags t on t.me = pu.me
    left join intros i on i.me = pu.me
    on conflict (user_id, year) do update set summary = excluded.summary, created_at = now()
    returning user_id
  )
  select count(*) into n from upserted;
  return n;
end;
$$;

-- Daily at 23:30 campus time: on the academic-year end, build the recaps and tell
-- each person once.
create or replace function private.run_recaps()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_year smallint := extract(year from v_today)::smallint;
  n integer;
begin
  if not private.flag_enabled('link_recap') or private.next_year_end() <> v_today then
    return 0;
  end if;
  if exists (select 1 from public.link_recaps where year = v_year and not coalesce((summary ->> 'partial')::boolean, false)) then
    return 0;
  end if;
  n := private.build_recaps(v_today);
  insert into public.notifications (user_id, kind, payload)
  select r.user_id, 'recap_ready', jsonb_build_object('year', v_year)
  from public.link_recaps r where r.year = v_year;
  return n;
end;
$$;

-- The admin can build this year's recap so far, as a preview. It is marked
-- partial, nobody is notified, and the year-end run replaces it.
create or replace function public.admin_build_recaps()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  n := private.build_recaps(private.next_year_end(), (now() at time zone 'Asia/Kolkata')::date);
  perform private.audit('recaps_built', 'recap', private.next_year_end()::text, null, jsonb_build_object('count', n));
  return jsonb_build_object('ok', true, 'count', n);
end;
$$;

create or replace function public.my_recap()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (private.viewer_ok() and private.flag_enabled('link_recap')) then null else
    (select jsonb_build_object('year', r.year, 'summary', r.summary, 'created_at', r.created_at)
     from public.link_recaps r where r.user_id = (select auth.uid()) order by r.year desc limit 1) end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-badges', '15 20 * * *', 'select private.award_all_badges()');
    perform cron.schedule('bitstag-recaps', '0 18 * * *', 'select private.run_recaps()');
  end if;
end;
$$;

revoke execute on function private.badge_stats(uuid), private.award_badges(uuid), private.on_link_award(),
  private.award_all_badges(), private.build_recaps(date, date), private.run_recaps()
from public, anon, authenticated;
revoke execute on function public.my_badges(), public.profile_badges(uuid), public.admin_build_recaps(), public.my_recap()
from public, anon;
grant execute on function public.my_badges(), public.profile_badges(uuid), public.admin_build_recaps(), public.my_recap()
to authenticated;
