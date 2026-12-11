-- BITStag Phase 5: public links lists, the connection finder, suggestions and
-- the link constellation.
--
-- Rules every function here follows (brief sections 6, 6a and 8):
-- * Only signed-in, onboarded, non-suspended people can ask (viewer_ok).
-- * Nobody blocked either way with the viewer appears, and suspended or
--   not-yet-onboarded people never appear.
-- * Someone who turned on "Hide my links list and count" has no visible list,
--   is never a step in someone else's path, never appears in someone else's
--   list or constellation, and never counts as a mutual. Their own direct
--   links still see them in their own lists.
-- * A wing tie counts only when the viewer can see both people's wing field.
-- * Names, photos and attributes are masked per field, exactly like
--   get_profile, so nothing linked-only reaches a stranger.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Can this person show up to the viewer in lists, paths and maps?
create or replace function private.graph_visible(p_viewer uuid, p_node uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_node = p_viewer or exists (
    select 1 from public.profiles p
    where p.id = p_node
      and p.onboarded_at is not null and p.status <> 'suspended'
      and not p.links_hidden
      and not private.is_blocked_between(p_viewer, p_node)
  );
$$;

-- Can the viewer see this person's wing field?
create or replace function private.wing_visible_to(p_viewer uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.field_visible(private.relation_to(p_viewer, p_user), v.wing)
    from public.profile_visibility v where v.user_id = p_user
  ), false);
$$;

-- A person's attributes that the viewer may see, one row each. key is what
-- matching uses; label is what is shown.
create or replace function private.visible_attributes(p_viewer uuid, p_user uuid)
returns table (kind text, key text, label text)
language sql
stable
security definer
set search_path = ''
as $$
  with r as (select private.relation_to(p_viewer, p_user) as rel),
       v as (select * from public.profile_visibility where user_id = p_user),
       p as (select * from public.profiles where id = p_user)
  select 'branch', p.branch_code, b.name
    from p cross join v cross join r join public.branches b on b.code = p.branch_code
    where private.field_visible(r.rel, v.branch)
  union all
  select 'hostel', p.hostel_id, h.name
    from p cross join v cross join r join public.hostels h on h.id = p.hostel_id
    where private.field_visible(r.rel, v.hostel)
  union all
  select 'hometown', lower(btrim(p.hometown)), btrim(p.hometown)
    from p cross join v cross join r
    where nullif(btrim(p.hometown), '') is not null and private.field_visible(r.rel, v.hometown)
  union all
  select bo.type::text, bo.id::text, coalesce(bo.short_name, bo.name)
    from public.profile_affiliations a
    join public.boards bo on bo.id = a.board_id
    cross join v cross join r
    where a.user_id = p_user and bo.status <> 'deleted'
      and private.field_visible(r.rel, case when bo.type = 'club' then v.clubs else v.departments end)
  union all
  select t.kind, lower(btrim(t.tag)), btrim(t.tag)
    from public.profile_tags t cross join v cross join r
    where t.user_id = p_user
      and private.field_visible(r.rel, case when t.kind = 'sport' then v.sports else v.hobbies end)
  union all
  select 'open_to', c.id, c.label
    from public.profile_open_to o
    join public.open_to_chips c on c.id = o.chip_id
    cross join v cross join r
    where o.user_id = p_user and private.field_visible(r.rel, v.open_to);
$$;

-- What two people visibly have in common, as the viewer sees it.
create or replace function private.shared_attributes(p_viewer uuid, p_a uuid, p_b uuid, p_include_open_to boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'label', s.label) order by s.ord, s.label), '[]'::jsonb)
  from (
    select distinct x.kind, x.label,
      array_position(array['hostel', 'branch', 'department', 'club', 'sport', 'hobby', 'hometown', 'open_to'], x.kind) as ord
    from private.visible_attributes(p_viewer, p_a) x
    join private.visible_attributes(p_viewer, p_b) y on y.kind = x.kind and y.key = x.key
    where p_include_open_to or x.kind <> 'open_to'
  ) s;
$$;

-- One person as a card for the viewer: name and photo masked per field.
create or replace function private.person_card(p_viewer uuid, p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'name', case when private.field_visible(r.rel, v.name) then p.display_name end,
    'photo_path', case when private.field_visible(r.rel, v.photo) then p.photo_path end,
    'branch_code', case when private.field_visible(r.rel, v.branch) then p.branch_code end,
    'hostel_id', case when private.field_visible(r.rel, v.hostel) then p.hostel_id end,
    'is_me', p.id = p_viewer,
    'linked', r.rel = 'linked'
  )
  from public.profiles p
  join public.profile_visibility v on v.user_id = p.id
  cross join lateral (select private.relation_to(p_viewer, p.id) as rel) r
  where p.id = p_user;
$$;

-- ---------------------------------------------------------------------------
-- Public links list: anyone on campus can see who someone is linked with,
-- unless that person hid it.
-- ---------------------------------------------------------------------------
create or replace function public.profile_links(p_user uuid, p_limit int default 30, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_hidden boolean;
  v_count int;
  v_mutuals int;
  v_items jsonb;
begin
  if v_me is null or not private.viewer_ok() then
    return null;
  end if;
  if p_user <> v_me and (not private.profile_listed(p_user) or private.is_blocked_between(v_me, p_user)) then
    return null;
  end if;
  select links_hidden into v_hidden from public.profiles where id = p_user;
  if v_hidden and p_user <> v_me then
    return jsonb_build_object('hidden', true);
  end if;

  with other as (
    select case when l.user_a = p_user then l.user_b else l.user_a end as id, l.created_at
    from public.links l
    where p_user in (l.user_a, l.user_b)
  ), shown as (
    select o.id, o.created_at
    from other o
    join public.profiles p on p.id = o.id
    where p.onboarded_at is not null and p.status <> 'suspended'
      and (p_user = v_me or o.id = v_me or not p.links_hidden)
      and not private.is_blocked_between(v_me, o.id)
  )
  select count(*)::int,
         count(*) filter (where p_user <> v_me and private.are_linked(v_me, s.id))::int
  into v_count, v_mutuals
  from shown s;

  select coalesce(jsonb_agg(c.card || jsonb_build_object('mutual', p_user <> v_me and (c.card ->> 'linked')::boolean)
                            order by c.created_at desc), '[]'::jsonb)
  into v_items
  from (
    select private.person_card(v_me, o.id) as card, o.created_at
    from (
      select case when l.user_a = p_user then l.user_b else l.user_a end as id, l.created_at
      from public.links l
      where p_user in (l.user_a, l.user_b)
    ) o
    join public.profiles p on p.id = o.id
    where p.onboarded_at is not null and p.status <> 'suspended'
      and (p_user = v_me or o.id = v_me or not p.links_hidden)
      and not private.is_blocked_between(v_me, o.id)
    order by o.created_at desc
    limit least(greatest(coalesce(p_limit, 30), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  ) c;

  return jsonb_build_object('hidden', coalesce(v_hidden, false) and p_user <> v_me,
                            'count', v_count, 'mutuals', v_mutuals, 'items', v_items);
end;
$$;

-- ---------------------------------------------------------------------------
-- Connection finder: shortest chain of links and wing ties between two
-- people, breadth-first, at most 6 steps.
-- ---------------------------------------------------------------------------
create table private.finder_queries (
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index finder_queries_user on private.finder_queries (user_id, created_at);
alter table private.finder_queries enable row level security;

create or replace function public.find_connection(p_to uuid, p_from uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_from uuid := coalesce(p_from, (select auth.uid()));
  v_started timestamptz := clock_timestamp();
  v_parents jsonb;
  v_frontier uuid[];
  v_next jsonb;
  v_depth int := 0;
  v_found boolean := false;
  v_node uuid;
  v_nodes uuid[] := '{}';
  v_kinds text[] := '{}';
  v_steps jsonb := '[]'::jsonb;
  v_hops jsonb := '[]'::jsonb;
  i int;
begin
  if v_me is null or not private.viewer_ok() then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if p_to is null then
    return jsonb_build_object('status', 'none');
  end if;

  -- 30 searches an hour per person. The lock makes parallel calls from the
  -- same person count one after another.
  perform pg_advisory_xact_lock(hashtext('bitstag.finder'), hashtext(v_me::text));
  delete from private.finder_queries where user_id = v_me and created_at < now() - interval '1 hour';
  if (select count(*) from private.finder_queries where user_id = v_me) >= 30 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  insert into private.finder_queries (user_id) values (v_me);

  if v_from = p_to then
    return jsonb_build_object('status', 'same');
  end if;
  -- Hidden, blocked or unlisted endpoints get the same answer as "no path".
  if not private.graph_visible(v_me, v_from) or not private.graph_visible(v_me, p_to) then
    return jsonb_build_object('status', 'none');
  end if;

  v_parents := jsonb_build_object(v_from::text, jsonb_build_object('p', null, 'k', null));
  v_frontier := array[v_from];

  while v_depth < 6 and cardinality(v_frontier) > 0 and not v_found loop
    -- Stop runaway searches: a 3 second budget and at most 20,000 people visited.
    if clock_timestamp() - v_started > interval '3 seconds'
       or (select count(*) from jsonb_object_keys(v_parents)) > 20000 then
      return jsonb_build_object('status', 'timeout');
    end if;
    v_depth := v_depth + 1;

    with f as (
      select unnest(v_frontier) as node
    ), edges as (
      select f.node, l.user_b as nb, 'link' as kind
        from f join public.links l on l.user_a = f.node
      union all
      select f.node, l.user_a, 'link'
        from f join public.links l on l.user_b = f.node
      union all
      select f.node, m2.user_id, 'wingies'
        from f
        join public.wing_members m1 on m1.user_id = f.node
        join public.wing_members m2 on m2.wing_id = m1.wing_id and m2.user_id <> f.node
        where private.wing_visible_to(v_me, f.node)
          and private.wing_visible_to(v_me, m2.user_id)
          and not private.is_blocked_between(f.node, m2.user_id)
    ), fresh as (
      select distinct on (e.nb) e.nb, e.node, e.kind
      from edges e
      where not (v_parents ? e.nb::text)
        and private.graph_visible(v_me, e.nb)
      order by e.nb, (e.kind = 'wingies'), e.node
    )
    select coalesce(jsonb_object_agg(nb::text, jsonb_build_object('p', node, 'k', kind)), '{}'::jsonb)
    into v_next
    from fresh;

    v_parents := v_parents || v_next;
    select coalesce(array_agg(k::uuid), '{}') into v_frontier from jsonb_object_keys(v_next) k;
    v_found := v_parents ? p_to::text;
  end loop;

  if not v_found then
    return jsonb_build_object('status', 'none');
  end if;

  -- Walk back from the target.
  v_node := p_to;
  while v_node is not null loop
    v_nodes := array_prepend(v_node, v_nodes);
    v_kinds := array_prepend(v_parents -> v_node::text ->> 'k', v_kinds);
    v_node := (v_parents -> v_node::text ->> 'p')::uuid;
  end loop;

  for i in 1 .. cardinality(v_nodes) loop
    v_steps := v_steps || jsonb_build_array(private.person_card(v_me, v_nodes[i]));
    if i > 1 then
      v_hops := v_hops || jsonb_build_array(jsonb_build_object(
        'kind', v_kinds[i],
        'shared', private.shared_attributes(v_me, v_nodes[i - 1], v_nodes[i], false)
      ));
    end if;
  end loop;

  return jsonb_build_object('status', 'found', 'steps', v_steps, 'hops', v_hops);
end;
$$;

-- ---------------------------------------------------------------------------
-- Suggestions: people the viewer may want to link with, ranked by visibly
-- shared attributes, mutual links and wing ties. Behind the "suggestions"
-- feature flag. Only leads to a profile; linking still needs a code.
-- ---------------------------------------------------------------------------
create or replace function public.suggestions(p_limit int default 10)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_result jsonb;
begin
  if v_me is null or not private.viewer_ok() or not private.flag_enabled('suggestions') then
    return '[]'::jsonb;
  end if;

  with mine as (
    select kind, key from private.visible_attributes(v_me, v_me)
  ), my_links as (
    select case when l.user_a = v_me then l.user_b else l.user_a end as id
    from public.links l where v_me in (l.user_a, l.user_b)
  ), pool as (
    -- People who share at least one attribute (checked for visibility below).
    select p.id from public.profiles p, public.profiles me
      where me.id = v_me and p.hostel_id = me.hostel_id
    union
    select p.id from public.profiles p, public.profiles me
      where me.id = v_me and p.branch_code = me.branch_code
    union
    select p.id from public.profiles p, public.profiles me
      where me.id = v_me and nullif(btrim(me.hometown), '') is not null
        and lower(btrim(p.hometown)) = lower(btrim(me.hometown))
    union
    select a2.user_id from public.profile_affiliations a1
      join public.profile_affiliations a2 on a2.board_id = a1.board_id
      where a1.user_id = v_me
    union
    select t2.user_id from public.profile_tags t1
      join public.profile_tags t2 on t2.kind = t1.kind and lower(t2.tag) = lower(t1.tag)
      where t1.user_id = v_me
    union
    select o2.user_id from public.profile_open_to o1
      join public.profile_open_to o2 on o2.chip_id = o1.chip_id
      where o1.user_id = v_me
    union
    -- Links of my links.
    select case when l.user_a = m.id then l.user_b else l.user_a end
      from my_links m join public.links l on m.id in (l.user_a, l.user_b)
    union
    select w2.user_id from public.wing_members w1
      join public.wing_members w2 on w2.wing_id = w1.wing_id
      where w1.user_id = v_me
  ), candidates as (
    select c.id
    from (select distinct id from pool) c
    join public.profiles p on p.id = c.id
    where c.id <> v_me
      and p.onboarded_at is not null and p.status <> 'suspended'
      and not private.are_linked(v_me, c.id)
      and not private.is_blocked_between(v_me, c.id)
    limit 1000
  ), scored as (
    select c.id,
      (select count(*)::int from my_links m
         join public.profiles mp on mp.id = m.id
         where private.are_linked(m.id, c.id)
           and not mp.links_hidden and mp.status <> 'suspended'
           and not private.is_blocked_between(v_me, m.id)
           and not (select links_hidden from public.profiles where id = c.id)) as mutuals,
      (private.wing_visible_to(v_me, c.id) and exists (
         select 1 from public.wing_members a join public.wing_members b on a.wing_id = b.wing_id
         where a.user_id = v_me and b.user_id = c.id)
       and not (select links_hidden from public.profiles where id = c.id)) as wingies,
      (select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'label', x.label) order by x.kind, x.label), '[]'::jsonb)
         from (select distinct t.kind, t.label from private.visible_attributes(v_me, c.id) t
               join mine on mine.kind = t.kind and mine.key = t.key) x) as shared
    from candidates c
  )
  select coalesce(jsonb_agg(row order by score desc, (row ->> 'id')), '[]'::jsonb)
  into v_result
  from (
    select private.person_card(v_me, s.id)
             || jsonb_build_object('mutuals', s.mutuals, 'wingies', s.wingies, 'shared', s.shared) as row,
           s.mutuals * 2 + jsonb_array_length(s.shared) + case when s.wingies then 3 else 0 end as score
    from scored s
    where s.mutuals > 0 or s.wingies or jsonb_array_length(s.shared) > 0
    order by score desc, s.id
    limit least(greatest(coalesce(p_limit, 10), 1), 30)
  ) ranked;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Link constellation: the viewer, their links and their links' links, for
-- the force-directed map. Capped (default 200 nodes, "show more" up to 600).
-- ---------------------------------------------------------------------------
create or replace function public.constellation(p_limit int default 200)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_limit int := least(greatest(coalesce(p_limit, 200), 20), 600);
  v_d1 uuid[];
  v_d2 uuid[];
  v_total int;
  v_nodes jsonb;
  v_edges jsonb;
begin
  if v_me is null or not private.viewer_ok() then
    return null;
  end if;

  -- My links (always shown to me, even if they hid their own list).
  select coalesce(array_agg(x.id order by x.created_at desc), '{}') into v_d1
  from (
    select case when l.user_a = v_me then l.user_b else l.user_a end as id, l.created_at
    from public.links l
    join public.profiles p on p.id = case when l.user_a = v_me then l.user_b else l.user_a end
    where v_me in (l.user_a, l.user_b)
      and p.onboarded_at is not null and p.status <> 'suspended'
  ) x;
  v_d1 := v_d1[1 : v_limit - 1];

  -- Their links, most connected first, through links whose lists are public.
  with second as (
    select case when l.user_a = d.id then l.user_b else l.user_a end as id, count(*) as ties
    from unnest(v_d1) d(id)
    join public.profiles dp on dp.id = d.id and not dp.links_hidden
    join public.links l on d.id in (l.user_a, l.user_b)
    group by 1
  )
  select coalesce(array_agg(s.id order by s.ties desc, s.id), '{}'), count(*)::int
  into v_d2, v_total
  from second s
  where s.id <> v_me and not (s.id = any (v_d1)) and private.graph_visible(v_me, s.id);
  v_total := v_total + cardinality(v_d1) + 1;
  v_d2 := v_d2[1 : greatest(v_limit - 1 - cardinality(v_d1), 0)];

  select jsonb_agg(private.person_card(v_me, n.id) || jsonb_build_object('depth', n.depth))
  into v_nodes
  from (
    select v_me as id, 0 as depth
    union all select unnest(v_d1), 1
    union all select unnest(v_d2), 2
  ) n;

  -- Edges among the nodes, never through someone's hidden list.
  select coalesce(jsonb_agg(jsonb_build_array(l.user_a, l.user_b)), '[]'::jsonb)
  into v_edges
  from public.links l
  join public.profiles pa on pa.id = l.user_a
  join public.profiles pb on pb.id = l.user_b
  where (l.user_a = v_me or l.user_a = any (v_d1) or l.user_a = any (v_d2))
    and (l.user_b = v_me or l.user_b = any (v_d1) or l.user_b = any (v_d2))
    and (v_me in (l.user_a, l.user_b) or (not pa.links_hidden and not pb.links_hidden));

  return jsonb_build_object('nodes', v_nodes, 'edges', v_edges, 'total', v_total,
                            'truncated', v_total > 1 + cardinality(v_d1) + cardinality(v_d2));
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.graph_visible(uuid, uuid),
  private.wing_visible_to(uuid, uuid),
  private.visible_attributes(uuid, uuid),
  private.shared_attributes(uuid, uuid, uuid, boolean),
  private.person_card(uuid, uuid)
from public, anon, authenticated;

revoke execute on function
  public.profile_links(uuid, int, int),
  public.find_connection(uuid, uuid),
  public.suggestions(int),
  public.constellation(int)
from public, anon;
grant execute on function
  public.profile_links(uuid, int, int),
  public.find_connection(uuid, uuid),
  public.suggestions(int),
  public.constellation(int)
to authenticated;
