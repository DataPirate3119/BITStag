-- BITStag Phase 15: fest mode (flag fest_mode stays OFF until the admin turns
-- it on). The admin sets a window, a tagline, a banner line, a badge label and
-- two theme colours. While the fest is on, the app shows the theme and people
-- can opt in to an "I'm here" badge, which disappears when the fest ends.
-- No official fest names or art: the admin types only plain text.

-- Writes go through admin_set_fest only.
revoke insert, update, delete on public.fest_config from anon, authenticated;
revoke update on public.fest_badges from anon, authenticated;

create or replace function private.fest_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.flag_enabled('fest_mode') and exists (
    select 1 from public.fest_config c
    where c.id = 1 and c.starts_at <= now() and c.ends_at > now());
$$;

-- What the app needs to draw the fest, plus whether I opted in.
create or replace function public.fest_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.fest_active() then jsonb_build_object('active', false) else jsonb_build_object(
    'active', true,
    'ends_at', c.ends_at,
    'tagline', c.tagline,
    'badge_label', coalesce(nullif(c.badge_label, ''), 'I''m here'),
    'banner', c.theme ->> 'banner',
    'primary', c.theme ->> 'primary',
    'accent', c.theme ->> 'accent',
    'here', exists (select 1 from public.fest_badges b where b.user_id = (select auth.uid()))
  ) end
  from public.fest_config c where c.id = 1;
$$;

-- The admin's view of the config, whatever the flag says.
create or replace function public.admin_fest_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.is_admin() then null else jsonb_build_object(
    'starts_at', c.starts_at, 'ends_at', c.ends_at, 'tagline', c.tagline, 'badge_label', c.badge_label,
    'banner', c.theme ->> 'banner', 'primary', c.theme ->> 'primary', 'accent', c.theme ->> 'accent',
    'flag', private.flag_enabled('fest_mode'), 'active', private.fest_active(),
    'badges', (select count(*) from public.fest_badges)
  ) end
  from public.fest_config c where c.id = 1;
$$;

create or replace function public.admin_set_fest(
  p_starts timestamptz,
  p_ends timestamptz,
  p_tagline text,
  p_banner text,
  p_badge_label text,
  p_primary text,
  p_accent text,
  p_notify boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  old public.fest_config;
  v_tagline text := nullif(btrim(coalesce(p_tagline, '')), '');
  v_banner text := nullif(btrim(coalesce(p_banner, '')), '');
  v_label text := nullif(btrim(coalesce(p_badge_label, '')), '');
  v_primary text := lower(nullif(btrim(coalesce(p_primary, '')), ''));
  v_accent text := lower(nullif(btrim(coalesce(p_accent, '')), ''));
begin
  if not private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts or p_ends > p_starts + interval '14 days' then
    return jsonb_build_object('ok', false, 'error', 'window');
  end if;
  if char_length(coalesce(v_tagline, '')) > 120 or char_length(coalesce(v_banner, '')) > 140
     or char_length(coalesce(v_label, '')) > 30 then
    return jsonb_build_object('ok', false, 'error', 'too_long');
  end if;
  -- Colours are plain 6-digit hex only, so they can go straight into CSS.
  if (v_primary is not null and v_primary !~ '^#[0-9a-f]{6}$') or (v_accent is not null and v_accent !~ '^#[0-9a-f]{6}$') then
    return jsonb_build_object('ok', false, 'error', 'colour');
  end if;
  select * into old from public.fest_config where id = 1 for update;
  -- A new fest starts with nobody badged.
  if old.starts_at is distinct from p_starts or old.ends_at is distinct from p_ends then
    delete from public.fest_badges;
  end if;
  update public.fest_config set
    starts_at = p_starts, ends_at = p_ends, tagline = v_tagline, badge_label = v_label,
    theme = jsonb_strip_nulls(jsonb_build_object('banner', v_banner, 'primary', v_primary, 'accent', v_accent)),
    updated_at = now()
  where id = 1;
  perform private.audit('fest_set', 'fest', '1', null,
    jsonb_build_object('starts_at', p_starts, 'ends_at', p_ends, 'notify', coalesce(p_notify, false)));
  -- Optional heads-up, only to people who turned fest updates on (off by default).
  if coalesce(p_notify, false) and private.flag_enabled('fest_mode') then
    insert into public.notifications (user_id, kind, payload)
    select s.user_id, 'fest_update', jsonb_build_object('tagline', coalesce(v_tagline, v_banner), 'starts_at', p_starts)
    from public.notification_settings s
    join public.profiles p on p.id = s.user_id
    where s.fest_updates and p.status = 'active';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Whether a profile shows the badge: only while the fest is on, and only to
-- people who can see the profile at all.
create or replace function public.fest_badge_shown(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.viewer_ok()
    and private.fest_active()
    and exists (select 1 from public.fest_badges b where b.user_id = p_user)
    and (p_user = (select auth.uid())
         or (private.profile_listed(p_user) and not private.is_blocked_between(p_user, (select auth.uid()))));
$$;

-- Badges go when the fest ends (hourly), so an old badge never reappears.
create or replace function private.clear_fest_badges()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare n integer;
begin
  delete from public.fest_badges
  where not exists (select 1 from public.fest_config c where c.id = 1 and c.ends_at > now());
  get diagnostics n = row_count;
  return n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bitstag-fest-badges', '7 * * * *', 'select private.clear_fest_badges()');
  end if;
end;
$$;

revoke execute on function private.fest_active(), private.clear_fest_badges() from public, anon, authenticated;
revoke execute on function public.fest_state(), public.admin_fest_config(),
  public.admin_set_fest(timestamptz, timestamptz, text, text, text, text, text, boolean), public.fest_badge_shown(uuid)
from public, anon;
grant execute on function public.fest_state(), public.admin_fest_config(),
  public.admin_set_fest(timestamptz, timestamptz, text, text, text, text, text, boolean), public.fest_badge_shown(uuid)
to authenticated;
