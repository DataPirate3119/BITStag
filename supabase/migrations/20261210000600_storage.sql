-- BITStag Phase 0: private storage buckets.
-- Every bucket is private. The app hands out short-lived signed URLs from the
-- server after checking the viewer may see the image (a linked-only photo must
-- not leak through a guessable URL). Uploads are resized, re-encoded and
-- stripped of EXIF/GPS before they are stored (Phase 1 / 7 upload function).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars',             'avatars',             false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('posts',               'posts',               false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('board-logos',         'board-logos',         false, 1048576, array['image/jpeg', 'image/png', 'image/webp']),
  ('announcement-images', 'announcement-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Personal buckets: files live under "<user id>/...", and only the owner can
-- touch them directly.
create policy "avatars and posts: owner reads" on storage.objects
  for select to authenticated
  using (bucket_id in ('avatars', 'posts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars and posts: owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('avatars', 'posts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars and posts: owner replaces" on storage.objects
  for update to authenticated
  using (bucket_id in ('avatars', 'posts') and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('avatars', 'posts') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars and posts: owner deletes" on storage.objects
  for delete to authenticated
  using (bucket_id in ('avatars', 'posts') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Board buckets: files live under "<board id>/...", managed by that board's
-- coordinators.
create or replace function private.is_coordinator_of_folder(p_folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.is_board_coordinator(p_folder::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;
grant execute on function private.is_coordinator_of_folder(text) to authenticated, service_role;

create policy "board images: coordinators read" on storage.objects
  for select to authenticated
  using (bucket_id in ('board-logos', 'announcement-images')
         and private.is_coordinator_of_folder((storage.foldername(name))[1]));
create policy "board images: coordinators upload" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('board-logos', 'announcement-images')
              and private.is_coordinator_of_folder((storage.foldername(name))[1]));
create policy "board images: coordinators delete" on storage.objects
  for delete to authenticated
  using (bucket_id in ('board-logos', 'announcement-images')
         and private.is_coordinator_of_folder((storage.foldername(name))[1]));
