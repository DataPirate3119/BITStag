-- BITStag Phase 12: introduction requests (flag: intro_requests).
--
-- From a chain of links, the requester asks the first person to introduce
-- them onward, up to 3 people in between; each one passes it on or declines.
-- The final person sees who is asking, the message and the chain, and can
-- accept (creates a link, origin 'intro') or decline. The requester only
-- ever learns "accepted" or "not accepted". 3 new requests a day, one
-- pending per requester and target, 7-day expiry (maintenance job), opt-out
-- via profiles.receive_intros, blocks respected at every step.

update public.feature_flags set enabled = true where key = 'intro_requests';

-- Can this pair take part in an intro hop right now?
create or replace function private.intro_pair_ok(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.are_linked(a, b) and not private.is_blocked_between(a, b);
$$;

create or replace function private.intro_person_ok(p uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p and status = 'active' and receive_intros
                 and onboarded_at is not null);
$$;

-- ---------------------------------------------------------------------------
-- Asking
-- ---------------------------------------------------------------------------
create or replace function public.request_intro(p_target uuid, p_chain uuid[], p_message text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_msg text := btrim(coalesce(p_message, ''));
  v_path uuid[];
  v_id uuid;
  i int;
begin
  if v_me is null or not private.viewer_ok() or not private.flag_enabled('intro_requests') then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if char_length(v_msg) not between 1 and 280 then
    return jsonb_build_object('ok', false, 'error', 'message');
  end if;
  if p_target is null or p_target = v_me or p_chain is null
     or cardinality(p_chain) not between 1 and 3
     or v_me = any(p_chain) or p_target = any(p_chain)
     or (select count(distinct x) from unnest(p_chain) x) <> cardinality(p_chain) then
    return jsonb_build_object('ok', false, 'error', 'chain');
  end if;
  if private.are_linked(v_me, p_target) then
    return jsonb_build_object('ok', false, 'error', 'already_linked');
  end if;

  -- Everyone along the way must take intros, and every step must be a live
  -- link with no block. Failures all look the same to the requester.
  v_path := array[v_me] || p_chain || array[p_target];
  for i in 1 .. cardinality(v_path) - 1 loop
    if not private.intro_pair_ok(v_path[i], v_path[i + 1]) then
      return jsonb_build_object('ok', false, 'error', 'chain');
    end if;
  end loop;
  for i in 2 .. cardinality(v_path) loop
    if not private.intro_person_ok(v_path[i]) then
      return jsonb_build_object('ok', false, 'error', 'chain');
    end if;
  end loop;
  -- People in between must be ones the finder could show this person: never
  -- someone who hides their links (otherwise this call would reveal them).
  for i in 1 .. cardinality(p_chain) loop
    if not private.graph_visible(v_me, p_chain[i]) then
      return jsonb_build_object('ok', false, 'error', 'chain');
    end if;
  end loop;
  if private.is_blocked_between(v_me, p_target) then
    return jsonb_build_object('ok', false, 'error', 'chain');
  end if;

  perform pg_advisory_xact_lock(hashtextextended('intro:' || v_me::text, 0));
  if (select count(*) from public.intro_requests where requester_id = v_me and created_at > now() - interval '24 hours') >= 3 then
    return jsonb_build_object('ok', false, 'error', 'daily_limit');
  end if;
  if exists (select 1 from public.intro_requests where requester_id = v_me and target_id = p_target and status = 'pending') then
    return jsonb_build_object('ok', false, 'error', 'pending');
  end if;

  insert into public.intro_requests (requester_id, target_id, message)
  values (v_me, p_target, v_msg)
  returning id into v_id;
  for i in 1 .. cardinality(p_chain) loop
    insert into public.intro_hops (request_id, position, intermediary_id, status)
    values (v_id, i, p_chain[i], case when i = 1 then 'pending' else 'waiting' end);
  end loop;
  insert into public.notifications (user_id, kind, payload)
  values (p_chain[1], 'intro_request', jsonb_build_object('request_id', v_id, 'role', 'pass', 'user_id', v_me));
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- Ends a request as "not accepted" and tells the requester only that.
create or replace function private.intro_not_accepted(p_request uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_requester uuid;
begin
  update public.intro_requests set status = 'not_accepted', decided_at = now()
  where id = p_request and status = 'pending'
  returning requester_id into v_requester;
  if v_requester is not null then
    insert into public.notifications (user_id, kind, payload)
    values (v_requester, 'intro_not_accepted', jsonb_build_object('request_id', p_request));
  end if;
end;
$$;

-- An intermediary passes the request on, or declines it.
create or replace function public.respond_intro_hop(p_request uuid, p_pass boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  r public.intro_requests;
  h public.intro_hops;
  v_next public.intro_hops;
  v_next_user uuid;
begin
  select * into r from public.intro_requests where id = p_request for update;
  select * into h from public.intro_hops where request_id = p_request and intermediary_id = v_me and status = 'pending';
  if r.id is null or h.request_id is null or r.status <> 'pending' or r.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;

  if not coalesce(p_pass, false) then
    update public.intro_hops set status = 'declined', decided_at = now() where request_id = p_request and position = h.position;
    perform private.intro_not_accepted(p_request);
    return jsonb_build_object('ok', true);
  end if;

  select * into v_next from public.intro_hops where request_id = p_request and position = h.position + 1;
  v_next_user := coalesce(v_next.intermediary_id, r.target_id);
  -- The step onward must still be a live link with no block, and the next
  -- person must still take intros; otherwise the request quietly ends.
  if not private.intro_pair_ok(v_me, v_next_user) or not private.intro_person_ok(v_next_user)
     or private.is_blocked_between(r.requester_id, v_next_user) then
    update public.intro_hops set status = 'passed', decided_at = now() where request_id = p_request and position = h.position;
    perform private.intro_not_accepted(p_request);
    return jsonb_build_object('ok', true);
  end if;

  update public.intro_hops set status = 'passed', decided_at = now() where request_id = p_request and position = h.position;
  if v_next.request_id is not null then
    update public.intro_hops set status = 'pending' where request_id = p_request and position = v_next.position;
    insert into public.notifications (user_id, kind, payload)
    values (v_next_user, 'intro_request', jsonb_build_object('request_id', p_request, 'role', 'pass', 'user_id', r.requester_id));
  else
    update public.intro_requests set reached_target_at = now() where id = p_request;
    insert into public.notifications (user_id, kind, payload)
    values (r.target_id, 'intro_request', jsonb_build_object('request_id', p_request, 'role', 'target', 'user_id', r.requester_id));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- The final person accepts (link + chat) or declines.
create or replace function public.respond_intro(p_request uuid, p_accept boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  r public.intro_requests;
  v_link uuid;
begin
  select * into r from public.intro_requests where id = p_request for update;
  if r.id is null or r.target_id <> v_me or r.reached_target_at is null or r.status <> 'pending' or r.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'unavailable');
  end if;
  if not coalesce(p_accept, false) or private.is_blocked_between(r.requester_id, v_me)
     or not exists (select 1 from public.profiles where id = r.requester_id and status = 'active') then
    perform private.intro_not_accepted(p_request);
    return jsonb_build_object('ok', true, 'accepted', false);
  end if;
  insert into public.links (user_a, user_b, origin)
  values (least(v_me, r.requester_id), greatest(v_me, r.requester_id), 'intro')
  on conflict (user_a, user_b) do nothing
  returning id into v_link;
  update public.intro_requests set status = 'accepted', decided_at = now() where id = p_request;
  insert into public.notifications (user_id, kind, payload)
  values (r.requester_id, 'intro_accepted', jsonb_build_object('request_id', p_request, 'user_id', v_me));
  return jsonb_build_object('ok', true, 'accepted', true);
end;
$$;

create or replace function public.cancel_intro(p_request uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.intro_requests set status = 'cancelled', decided_at = now()
  where id = p_request and requester_id = (select auth.uid()) and status = 'pending';
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading: what's waiting for me, and what I asked
-- ---------------------------------------------------------------------------
create or replace function public.my_intros()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id)
  select case when not private.viewer_ok() then null else jsonb_build_object(
    -- Asked of me as the final person: requester, message and the chain.
    'incoming', (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', r.id, 'message', r.message, 'created_at', r.created_at, 'expires_at', r.expires_at,
                   'requester', private.person_card(me.id, r.requester_id),
                   'chain', (select coalesce(jsonb_agg(private.person_card(me.id, h.intermediary_id) order by h.position), '[]'::jsonb)
                             from public.intro_hops h where h.request_id = r.id))
                 order by r.reached_target_at desc), '[]'::jsonb)
                 from public.intro_requests r, me
                 where r.target_id = me.id and r.status = 'pending' and r.reached_target_at is not null and r.expires_at > now()),
    -- Waiting for me to pass on: who asks, who they want to meet, the message.
    'to_pass', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', r.id, 'message', r.message, 'created_at', r.created_at, 'expires_at', r.expires_at,
                  'requester', private.person_card(me.id, r.requester_id),
                  'next', private.person_card(me.id, coalesce(
                            (select n.intermediary_id from public.intro_hops n where n.request_id = r.id and n.position = h.position + 1),
                            r.target_id)),
                  'target', private.person_card(me.id, r.target_id))
                order by r.created_at desc), '[]'::jsonb)
                from public.intro_hops h join public.intro_requests r on r.id = h.request_id, me
                where h.intermediary_id = me.id and h.status = 'pending' and r.status = 'pending' and r.expires_at > now()),
    -- What I asked: status only ("pending", "accepted", "not accepted"...).
    'sent', (select coalesce(jsonb_agg(jsonb_build_object(
               'id', r.id, 'message', r.message, 'created_at', r.created_at, 'expires_at', r.expires_at,
               'status', r.status, 'target', private.person_card(me.id, r.target_id))
             order by r.created_at desc), '[]'::jsonb)
             from (select r2.* from public.intro_requests r2, me where r2.requester_id = me.id order by r2.created_at desc limit 30) r, me)
  ) end
  from me;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.intro_pair_ok(uuid, uuid), private.intro_person_ok(uuid), private.intro_not_accepted(uuid)
from public, anon, authenticated;
revoke execute on function
  public.request_intro(uuid, uuid[], text), public.respond_intro_hop(uuid, boolean), public.respond_intro(uuid, boolean),
  public.cancel_intro(uuid), public.my_intros()
from public, anon;
grant execute on function
  public.request_intro(uuid, uuid[], text), public.respond_intro_hop(uuid, boolean), public.respond_intro(uuid, boolean),
  public.cancel_intro(uuid), public.my_intros()
to authenticated;
