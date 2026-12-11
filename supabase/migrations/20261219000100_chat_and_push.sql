-- BITStag Phase 6: 1:1 chat, the notification feed, and Web Push.
--
-- Chat rows already exist (direct_messages, Phase 0) with RLS: only two
-- linked people can read or write, unlinking or blocking closes the chat.
-- This adds the chat list, unread counts, notifications for new messages
-- (new links already notify, Phase 3), and the push pipeline:
--
--   notification row -> trigger -> pg_net HTTP call -> Edge Function
--   "send-push" -> Web Push to the person's devices
--
-- The Edge Function registers its own URL the first time it runs and gets a
-- shared secret back, so no URL or secret is ever typed by hand. Until it has
-- registered (and in local tests, which have no pg_net), notifications simply
-- stay in the in-app feed.

-- ---------------------------------------------------------------------------
-- Chat list and unread counts
-- ---------------------------------------------------------------------------
create or replace function public.my_chats()
returns table (
  id uuid, name text, photo_path text, last_body text, last_at timestamptz, last_from_me boolean, unread int
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id),
  pairs as (
    select case when l.user_a = me.id then l.user_b else l.user_a end as other, l.user_a, l.user_b
    from public.links l cross join me
    where me.id in (l.user_a, l.user_b)
  )
  select pr.id, pr.display_name, pr.photo_path, m.body, m.created_at, m.sender_id = (select id from me),
         (select count(*)::int from public.direct_messages d
          where d.user_a = p.user_a and d.user_b = p.user_b and d.sender_id = p.other and d.read_at is null)
  from pairs p
  cross join lateral (
    select d.body, d.created_at, d.sender_id from public.direct_messages d
    where d.user_a = p.user_a and d.user_b = p.user_b
    order by d.created_at desc limit 1
  ) m
  join public.profiles pr on pr.id = p.other
  where private.viewer_ok() and pr.status <> 'suspended'
  order by m.created_at desc
  limit 100;
$$;

create or replace function public.unread_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'messages', (select count(*) from public.direct_messages d
                 join public.profiles sp on sp.id = d.sender_id
                 where (select auth.uid()) in (d.user_a, d.user_b) and d.sender_id <> (select auth.uid())
                   and d.read_at is null and sp.status <> 'suspended' and private.are_linked(d.user_a, d.user_b)),
    'notifications', (select count(*) from public.notifications n
                      where n.user_id = (select auth.uid()) and n.read_at is null and n.kind <> 'message')
  );
$$;

-- Marks every message from one person to me as read; returns how many.
create or replace function public.mark_chat_read(p_other uuid)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_n int;
begin
  if v_me is null or p_other is null or not private.are_linked(v_me, p_other) then
    return 0;
  end if;
  update public.direct_messages set read_at = now()
  where user_a = least(v_me, p_other) and user_b = greatest(v_me, p_other)
    and sender_id = p_other and read_at is null;
  get diagnostics v_n = row_count;
  update public.notifications set read_at = now()
  where user_id = v_me and kind = 'message' and read_at is null and payload ->> 'from' = p_other::text;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification feed
-- ---------------------------------------------------------------------------
create or replace function public.my_notifications(p_limit int default 50)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by (x ->> 'created_at') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'created_at', n.created_at, 'read', n.read_at is not null,
      'payload', n.payload - 'body',
      'actor', case
        when n.payload ? 'from' then private.person_card(n.user_id, (n.payload ->> 'from')::uuid)
        when n.payload ? 'user_id' then private.person_card(n.user_id, (n.payload ->> 'user_id')::uuid)
      end
    ) as x
    from public.notifications n
    where n.user_id = (select auth.uid())
    order by n.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
  ) s;
$$;

create or replace function public.mark_notifications_read()
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  update public.notifications set read_at = now()
  where user_id = (select auth.uid()) and read_at is null and kind <> 'message';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- New message: one waiting notification per sender. While it is unread, more
-- messages from the same person only refresh it (no new insert, so no new
-- push): a burst of messages is one alert.
create or replace function private.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_to uuid := case when new.sender_id = new.user_a then new.user_b else new.user_a end;
begin
  update public.notifications
  set payload = jsonb_build_object('from', new.sender_id, 'message_id', new.id), created_at = now()
  where user_id = v_to and kind = 'message' and read_at is null and payload ->> 'from' = new.sender_id::text;
  if not found then
    insert into public.notifications (user_id, kind, payload)
    values (v_to, 'message', jsonb_build_object('from', new.sender_id, 'message_id', new.id));
  end if;
  return new;
end;
$$;
drop trigger if exists direct_messages_notify on public.direct_messages;
create trigger direct_messages_notify after insert on public.direct_messages
  for each row execute function private.notify_new_message();

-- Chat updates arrive live while a chat is open (Supabase Realtime applies
-- the same RLS). Only on hosted projects, which have the publication.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages') then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Web Push pipeline
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end;
$$;

-- What happened to the phone alert for a notification: null = not decided
-- yet, sent, held (quiet hours or a temporary push-service failure; goes out
-- in the next summary), summarized (went out in a summary), skipped (switched
-- off, over the daily cap, or no devices), failed (every device refused).
alter table public.notifications add column if not exists push_state text
  check (push_state in ('sent', 'held', 'summarized', 'skipped', 'failed'));
create index if not exists notifications_held on public.notifications (user_id) where push_state = 'held';

create table private.push_config (
  id int primary key default 1 check (id = 1),
  dispatch_url text,
  dispatch_secret text not null default encode(extensions.gen_random_bytes(32), 'hex'),
  registered_at timestamptz
);
alter table private.push_config enable row level security;
insert into private.push_config default values on conflict do nothing;

-- The Edge Function calls this (service role only) with its own URL and gets
-- the shared secret it must see on every dispatch call.
create or replace function public.push_register(p_url text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  if p_url !~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/send-push$'
     and p_url !~ '^http://(127\.0\.0\.1|localhost|kong)(:[0-9]+)?/functions/v1/send-push$' then
    raise exception 'unexpected function URL' using errcode = '22023';
  end if;
  update private.push_config set dispatch_url = p_url, registered_at = now() where id = 1
  returning dispatch_secret into v_secret;
  return v_secret;
end;
$$;

-- Everything the Edge Function needs to decide about one notification.
create or replace function public.push_job(p_notification uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'notification', jsonb_build_object('id', n.id, 'kind', n.kind, 'payload', n.payload, 'created_at', n.created_at,
                                       'read', n.read_at is not null, 'pushed', n.push_state is not null),
    'actor_name', (select case when private.field_visible(private.relation_to(n.user_id, a.id), v.name)
                               then a.display_name end
                   from public.profiles a join public.profile_visibility v on v.user_id = a.id
                   where a.id = coalesce((n.payload ->> 'from')::uuid, (n.payload ->> 'user_id')::uuid)),
    'message_body', (select d.body from public.direct_messages d where d.id = (n.payload ->> 'message_id')::uuid),
    'settings', to_jsonb(s) - 'user_id' - 'updated_at' - 'ios_hint_shown_at',
    'pushes_today', (select count(*) from public.notifications x
                     where x.user_id = n.user_id and x.kind <> 'message' and x.push_state = 'sent'
                       and x.pushed_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth_secret))
                               from public.push_subscriptions p where p.user_id = n.user_id), '[]'::jsonb)
  )
  from public.notifications n
  join public.notification_settings s on s.user_id = n.user_id
  where n.id = p_notification;
$$;

-- Record the outcome for one alert and drop subscriptions the push service
-- said are gone.
create or replace function public.push_done(p_notification uuid, p_state text, p_dead text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_state not in ('sent', 'held', 'skipped', 'failed') then
    raise exception 'bad push state' using errcode = '22023';
  end if;
  update public.notifications
  set push_state = p_state, pushed_at = case when p_state = 'sent' then now() else pushed_at end
  where id = p_notification;
  if p_state = 'sent' then
    update public.push_subscriptions set last_used_at = now()
    where user_id = (select user_id from public.notifications where id = p_notification);
  end if;
  if p_dead is not null and cardinality(p_dead) > 0 then
    delete from public.push_subscriptions where endpoint = any (p_dead);
  end if;
end;
$$;

-- People with alerts held back (quiet hours), for the summary push that
-- goes out once quiet hours end. Last 12 hours only.
create or replace function public.push_held()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', h.user_id, 'ids', h.ids, 'count', cardinality(h.ids),
    'settings', to_jsonb(s) - 'user_id' - 'updated_at' - 'ios_hint_shown_at',
    'subscriptions', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth_secret)), '[]'::jsonb)
                      from public.push_subscriptions p where p.user_id = h.user_id)
  )), '[]'::jsonb)
  from (
    select n.user_id, array_agg(n.id) as ids
    from public.notifications n
    where n.push_state = 'held' and n.read_at is null
      and n.created_at > now() - interval '12 hours'
      and exists (select 1 from public.push_subscriptions p where p.user_id = n.user_id)
    group by n.user_id
  ) h
  join public.notification_settings s on s.user_id = h.user_id;
$$;

-- Outcome of a summary: summarized (delivered) or failed (every device
-- refused for good). After a temporary failure the function calls nothing,
-- so the alerts stay held and the next run tries again (for 12 hours).
create or replace function public.push_mark_held(p_ids uuid[], p_state text, p_dead text[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_state not in ('summarized', 'failed') then
    raise exception 'bad push state' using errcode = '22023';
  end if;
  update public.notifications set push_state = p_state, pushed_at = case when p_state = 'summarized' then now() end
  where id = any (p_ids) and push_state = 'held';
  if p_dead is not null and cardinality(p_dead) > 0 then
    delete from public.push_subscriptions where endpoint = any (p_dead);
  end if;
end;
$$;

-- Fire the dispatch call for every new notification. Fire-and-forget:
-- pg_net queues it, so a slow push never slows the insert down.
create or replace function private.dispatch_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.push_config;
begin
  select * into c from private.push_config where id = 1;
  if c.dispatch_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return new;
  end if;
  if not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)'
  using c.dispatch_url,
        jsonb_build_object('notification_id', new.id),
        jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.dispatch_secret);
  return new;
end;
$$;
drop trigger if exists notifications_dispatch_push on public.notifications;
create trigger notifications_dispatch_push after insert on public.notifications
  for each row execute function private.dispatch_push();

-- Every 30 minutes: ask the function to send summaries of alerts held back
-- during quiet hours (it sends only to people whose quiet hours are over).
create or replace function private.dispatch_held_pushes()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.push_config;
begin
  select * into c from private.push_config where id = 1;
  if c.dispatch_url is null or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 20000)'
  using c.dispatch_url, '{"held": true}'::jsonb,
        jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.dispatch_secret);
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-held-pushes', '*/30 * * * *', 'select private.dispatch_held_pushes()');
  end if;
end;
$$;

-- Old feed entries go after 60 days (daily at 03:15 IST).
create index if not exists notifications_created on public.notifications (created_at);
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-old-notifications', '45 21 * * *',
                          $c$delete from public.notifications where created_at < now() - interval '60 days'$c$);
  end if;
end;
$$;

-- This browser's push subscription now belongs to the signed-in person. An
-- endpoint is one browser profile, so on a shared device the last person to
-- turn notifications on gets them (and signing out releases it).
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null or not private.viewer_ok() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = v_me and endpoint <> p_endpoint) >= 10 then
    raise exception 'too many devices' using errcode = '23514';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_secret)
  values (v_me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
        created_at = now(), last_used_at = null;
end;
$$;

-- Whether this browser's subscription is the caller's, and releasing it.
create or replace function public.push_subscription_mine(p_endpoint text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid()));
$$;

create or replace function public.push_unsubscribe(p_endpoint text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke execute on function
  private.notify_new_message(), private.dispatch_push(), private.dispatch_held_pushes()
from public, anon, authenticated;

revoke execute on function
  public.push_register(text), public.push_job(uuid), public.push_done(uuid, text, text[]),
  public.push_held(), public.push_mark_held(uuid[], text, text[])
from public, anon, authenticated;
grant execute on function
  public.push_register(text), public.push_job(uuid), public.push_done(uuid, text, text[]),
  public.push_held(), public.push_mark_held(uuid[], text, text[])
to service_role;

revoke execute on function
  public.my_chats(), public.unread_counts(), public.mark_chat_read(uuid),
  public.my_notifications(int), public.mark_notifications_read(),
  public.push_subscribe(text, text, text), public.push_subscription_mine(text), public.push_unsubscribe(text)
from public, anon;
grant execute on function
  public.my_chats(), public.unread_counts(), public.mark_chat_read(uuid),
  public.my_notifications(int), public.mark_notifications_read(),
  public.push_subscribe(text, text, text), public.push_subscription_mine(text), public.push_unsubscribe(text)
to authenticated;
