-- BITStag Phase 7: posts (one photo + caption, each public or linked-only).
--
-- Who sees a post: its author; otherwise only signed-in, onboarded people who
-- may see the author at all (neither suspended nor blocked either way), and
-- for a linked-only post only people with a real link (a wing tie is not
-- enough). The photo file follows the same rule through storage RLS, and the
-- app hands out short-lived signed URLs.

-- ---------------------------------------------------------------------------
-- One rule, used by the table policy, the photo policy and the list function
-- ---------------------------------------------------------------------------
-- Always about the signed-in caller, so it can't be used to ask about others.
create or replace function private.post_visible(p_author uuid, p_visibility public.visibility, p_removed timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    (select auth.uid()) = p_author
    or (p_removed is null
        and private.viewer_ok()
        and private.profile_listed(p_author)
        and not private.is_blocked_between(p_author, (select auth.uid()))
        and (p_visibility = 'public' or private.are_linked(p_author, (select auth.uid()))))
  );
$$;
revoke execute on function private.post_visible(uuid, public.visibility, timestamptz) from public, anon;
grant execute on function private.post_visible(uuid, public.visibility, timestamptz) to authenticated;

drop policy if exists "posts: visible to the right people" on public.posts;
create policy "posts: visible to the right people" on public.posts
  for select to authenticated
  using ((select private.is_staff()) or private.post_visible(author_id, visibility, removed_at));

-- ---------------------------------------------------------------------------
-- New posts: photo must be in the author's own folder and used once; 10 posts
-- a day, counted from a log so deleting posts doesn't free up slots.
-- ---------------------------------------------------------------------------
alter table public.posts add constraint posts_image_path_unique unique (image_path);

create table private.post_log (
  author_id uuid not null,
  created_at timestamptz not null default now()
);
create index post_log_author_time on private.post_log (author_id, created_at);
alter table private.post_log enable row level security;
create or replace function private.prepare_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.image_path !~ ('^' || new.author_id::text || '/[a-z0-9-]+\.webp$') then
    raise exception 'The photo must be uploaded to your own folder' using errcode = '22023';
  end if;
  new.caption := nullif(btrim(new.caption), '');
  new.created_at := clock_timestamp();
  new.removed_at := null;
  perform pg_advisory_xact_lock(hashtextextended('post:' || new.author_id::text, 0));
  if (select count(*) from private.post_log
      where author_id = new.author_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'You can share 10 posts a day' using errcode = '23514', hint = 'post_daily_limit';
  end if;
  insert into private.post_log (author_id) values (new.author_id);
  delete from private.post_log where author_id = new.author_id and created_at < now() - interval '2 days';
  return new;
end;
$$;
revoke execute on function private.prepare_post() from public, anon, authenticated;
drop trigger if exists posts_prepare on public.posts;
create trigger posts_prepare before insert on public.posts
  for each row execute function private.prepare_post();

-- Edits keep the caption tidy (caption and visibility are the only columns
-- people can update).
create or replace function private.tidy_post_caption()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.caption := nullif(btrim(new.caption), '');
  return new;
end;
$$;
revoke execute on function private.tidy_post_caption() from public, anon, authenticated;
drop trigger if exists posts_tidy_caption on public.posts;
create trigger posts_tidy_caption before update of caption on public.posts
  for each row execute function private.tidy_post_caption();

-- ---------------------------------------------------------------------------
-- Photos: readable only while the post they belong to is visible to you
-- (or to a moderator reviewing a report)
-- ---------------------------------------------------------------------------
create or replace function private.can_view_post_image(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.posts p
    where p.image_path = p_name
      and (private.is_staff() or private.post_visible(p.author_id, p.visibility, p.removed_at))
  );
$$;
revoke execute on function private.can_view_post_image(text) from public, anon;
grant execute on function private.can_view_post_image(text) to authenticated;

drop policy if exists "posts: visible post photos readable" on storage.objects;
create policy "posts: visible post photos readable" on storage.objects
  for select to authenticated
  using (bucket_id = 'posts' and private.can_view_post_image(name));

-- ---------------------------------------------------------------------------
-- Lists: one person's posts (p_user), or your feed (p_user null: your own
-- posts and those of people you're linked with). Newest first, paged by time.
-- ---------------------------------------------------------------------------
create or replace function public.list_posts(p_user uuid default null, p_before timestamptz default null, p_limit int default 24)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'image_path', p.image_path, 'caption', p.caption, 'visibility', p.visibility,
           'created_at', p.created_at, 'is_mine', p.author_id = me.id,
           'author', private.person_card(me.id, p.author_id)
         ) order by p.created_at desc), '[]'::jsonb)
  from (
    select p.* from public.posts p cross join me
    where me.id is not null
      -- Authors first (me and my links, or one person), so the
      -- (author_id, created_at) index does the work.
      and p.author_id in (
        select case when p_user is not null then p_user else me.id end
        union all
        select case when l.user_a = me.id then l.user_b else l.user_a end
        from public.links l
        where p_user is null and me.id in (l.user_a, l.user_b)
      )
      and (p_before is null or p.created_at < p_before)
      and private.post_visible(p.author_id, p.visibility, p.removed_at)
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 24), 1), 50)
  ) p cross join me;
$$;

create or replace function public.get_post(p_post uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'image_path', p.image_path, 'caption', p.caption, 'visibility', p.visibility,
    'created_at', p.created_at, 'is_mine', p.author_id = (select auth.uid()),
    'author', private.person_card((select auth.uid()), p.author_id)
  )
  from public.posts p
  -- Moderators (signed in with their second factor) can open a reported post.
  where p.id = p_post
    and (private.is_staff() or private.post_visible(p.author_id, p.visibility, p.removed_at));
$$;

revoke execute on function public.list_posts(uuid, timestamptz, int), public.get_post(uuid) from public, anon;
grant execute on function public.list_posts(uuid, timestamptz, int), public.get_post(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Photo files of deleted posts (by the author, an admin or account deletion)
-- are queued here; the send-push Edge Function removes them through the
-- Storage API on its 30-minute run (Supabase refuses SQL deletes on storage).
-- ---------------------------------------------------------------------------
create table private.file_cleanup (
  id bigint generated always as identity primary key,
  bucket text not null,
  path text not null,
  queued_at timestamptz not null default now()
);
alter table private.file_cleanup enable row level security;

create or replace function private.queue_post_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.file_cleanup (bucket, path) values ('posts', old.image_path);
  return old;
end;
$$;
revoke execute on function private.queue_post_file() from public, anon, authenticated;
drop trigger if exists posts_queue_file on public.posts;
create trigger posts_queue_file after delete on public.posts
  for each row execute function private.queue_post_file();

create or replace function public.file_cleanup_batch(p_limit int default 100)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bucket', bucket, 'path', path)), '[]'::jsonb)
  from (select * from private.file_cleanup order by id limit least(greatest(coalesce(p_limit, 100), 1), 500)) f;
$$;

create or replace function public.file_cleanup_done(p_ids bigint[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from private.file_cleanup where id = any (p_ids);
$$;
revoke execute on function public.file_cleanup_batch(int), public.file_cleanup_done(bigint[]) from public, anon, authenticated;
grant execute on function public.file_cleanup_batch(int), public.file_cleanup_done(bigint[]) to service_role;
