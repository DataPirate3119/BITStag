-- Local and staging sample data. NOT applied to production.
-- `supabase db reset` runs this after the migrations. Every account here is
-- fictional: emails use batch year 2099, which no real student has.
-- Board slots, hostels, places and chips are real reference data and come from
-- the migrations instead.

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data,
                        confirmation_token, recovery_token, email_change_token_new, email_change,
                        created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(),
       '{"provider": "google", "providers": ["google"]}'::jsonb,
       jsonb_build_object('full_name', u.full_name),
       '', '', '', '', now(), now()
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, 'f20990001@pilani.bits-pilani.ac.in', 'Test Admin'),
  ('00000000-0000-4000-8000-000000000002'::uuid, 'f20990002@pilani.bits-pilani.ac.in', 'Aarav Test'),
  ('00000000-0000-4000-8000-000000000003'::uuid, 'f20990003@pilani.bits-pilani.ac.in', 'Bhavna Test'),
  ('00000000-0000-4000-8000-000000000004'::uuid, 'f20990004@pilani.bits-pilani.ac.in', 'Chirag Test'),
  ('00000000-0000-4000-8000-000000000005'::uuid, 'f20990005@pilani.bits-pilani.ac.in', 'Diya Test'),
  ('00000000-0000-4000-8000-000000000006'::uuid, 'f20990006@pilani.bits-pilani.ac.in', 'Eshan Test')
) as u(id, email, full_name);

update public.profiles p set
  student_id = s.student_id, branch_code = s.branch, hostel_id = s.hostel, hometown = s.hometown,
  room_number = s.room, cgpa = s.cgpa, birthday = s.birthday,
  consent_at = now(), onboarded_at = now()
from (values
  ('00000000-0000-4000-8000-000000000001'::uuid, '2099A7PS0001P', 'A7', 'budh',    'Jaipur',  '101', 8.10, date '2005-04-12'),
  ('00000000-0000-4000-8000-000000000002'::uuid, '2099A7PS0002P', 'A7', 'budh',    'Pune',    '102', 7.50, date '2005-08-30'),
  ('00000000-0000-4000-8000-000000000003'::uuid, '2099AAPS0003P', 'AA', 'meera',   'Kolkata', '210', 9.20, date '2006-01-05'),
  ('00000000-0000-4000-8000-000000000004'::uuid, '2099B4A70004P', 'B4', 'gandhi',  'Delhi',   '015', 6.80, date '2005-11-19'),
  ('00000000-0000-4000-8000-000000000005'::uuid, '2099A3PS0005P', 'A3', 'meera',   'Chennai', '044', 8.70, date '2005-06-02'),
  ('00000000-0000-4000-8000-000000000006'::uuid, '2099A4PS0006P', 'A4', 'budh',    'Indore',  '103', 7.90, date '2006-02-14')
) as s(id, student_id, branch, hostel, hometown, room, cgpa, birthday)
where p.id = s.id;

insert into public.user_roles (user_id, role) values ('00000000-0000-4000-8000-000000000001', 'admin');

-- A small chain: Aarav - Bhavna - Chirag - Diya. Eshan is a wingie of Aarav.
insert into public.links (user_a, user_b, origin) values
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'code'),
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'qr'),
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005', 'code');

insert into public.wings (id, hostel_id, name, created_by) values
  ('00000000-0000-4000-9000-000000000001', 'budh', 'Test wing', '00000000-0000-4000-8000-000000000002');
insert into public.wing_members (user_id, wing_id) values
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-9000-000000000001'),
  ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-9000-000000000001');

insert into public.profile_tags (user_id, kind, tag) values
  ('00000000-0000-4000-8000-000000000002', 'hobby', 'Badminton at SAC'),
  ('00000000-0000-4000-8000-000000000003', 'hobby', 'Badminton at SAC'),
  ('00000000-0000-4000-8000-000000000004', 'sport', 'Football');
insert into public.profile_open_to (user_id, chip_id) values
  ('00000000-0000-4000-8000-000000000002', 'study_partner'),
  ('00000000-0000-4000-8000-000000000003', 'project_team');
insert into public.profile_prompts (user_id, position, body) values
  ('00000000-0000-4000-8000-000000000002', 1, 'Ask me about: the best mess food day');

-- One live board with a founder and a member, for staging walkthroughs.
update public.boards set status = 'active', description = 'Sample board for testing'
where campus = 'pilani' and lower(name) = 'coding club';
insert into public.board_members (board_id, user_id, role)
select id, '00000000-0000-4000-8000-000000000003'::uuid, 'founder'::public.board_member_role from public.boards where lower(name) = 'coding club'
union all
select id, '00000000-0000-4000-8000-000000000002'::uuid, 'member'::public.board_member_role from public.boards where lower(name) = 'coding club';
insert into public.board_followers (board_id, user_id)
select id, '00000000-0000-4000-8000-000000000005' from public.boards where lower(name) = 'coding club';

-- Local and staging have no real student directory, so IDs are self-asserted there.
update public.app_settings set value = '"self_asserted"' where key = 'id_verification_source';
