-- BITStag Phase 14: shareable BITStag card.
--
-- The card is drawn in the browser. This function hands it only what a
-- stranger could already see on the profile (public fields), so a shared
-- image never carries a Linked only detail. The live code is not returned
-- here: the page reads it from my_code() only when the person ticks
-- "include my live code".

create or replace function public.my_share_card()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.viewer_ok() then null else jsonb_build_object(
    'id', p.id,
    'verified', p.id_verification = 'verified',
    'name', case when private.field_visible('stranger', v.name) then p.display_name end,
    'photo_path', case when private.field_visible('stranger', v.photo) then p.photo_path end,
    'branch', case when private.field_visible('stranger', v.branch) then
      (select b.name from public.branches b where b.code = p.branch_code) end,
    'open_to', case when private.field_visible('stranger', v.open_to) then coalesce((
      select jsonb_agg(c.label order by c.sort_order)
      from public.profile_open_to o join public.open_to_chips c on c.id = o.chip_id
      where o.user_id = p.id), '[]'::jsonb) else '[]'::jsonb end
  ) end
  from public.profiles p
  join public.profile_visibility v on v.user_id = p.id
  where p.id = (select auth.uid());
$$;
revoke execute on function public.my_share_card() from public, anon;
grant execute on function public.my_share_card() to authenticated;
