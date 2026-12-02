-- 0003 — Phase 2 seed: 10 demo profiles and the 5 task templates (SPEC §9, §14.2).
-- Demo profiles get an auth.users row (no password: they cannot sign in) so the
-- profiles foreign key holds, then a completed profile row. Idempotent.
-- Run after 0002.

begin;

/* --------------------------- demo auth users ----------------------------- */

do $$
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data
  )
  select
    '00000000-0000-0000-0000-000000000000'::uuid,
    v.id,
    'authenticated',
    'authenticated',
    v.email,
    null,
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('name', v.name, 'demo', true)
  from (values
    ('11111111-1111-4111-8111-111111111101'::uuid, 'nino.demo@cofoundlab.app', 'ნინო ბერიძე'),
    ('11111111-1111-4111-8111-111111111102'::uuid, 'giorgi.demo@cofoundlab.app', 'გიორგი კაპანაძე'),
    ('11111111-1111-4111-8111-111111111103'::uuid, 'tamar.demo@cofoundlab.app', 'თამარ ლომიძე'),
    ('11111111-1111-4111-8111-111111111104'::uuid, 'levan.demo@cofoundlab.app', 'ლევან წიკლაური'),
    ('11111111-1111-4111-8111-111111111105'::uuid, 'ana.demo@cofoundlab.app', 'ანა მჭედლიშვილი'),
    ('11111111-1111-4111-8111-111111111106'::uuid, 'sandro.demo@cofoundlab.app', 'სანდრო ღვინიაშვილი'),
    ('11111111-1111-4111-8111-111111111107'::uuid, 'mariam.demo@cofoundlab.app', 'მარიამ ჯიშკარიანი'),
    ('11111111-1111-4111-8111-111111111108'::uuid, 'davit.demo@cofoundlab.app', 'დავით ხარაძე'),
    ('11111111-1111-4111-8111-111111111109'::uuid, 'nika.demo@cofoundlab.app', 'ნიკა ბაქრაძე'),
    ('11111111-1111-4111-8111-111111111110'::uuid, 'elene.demo@cofoundlab.app', 'ელენე სალაძე')
  ) as v(id, email, name)
  on conflict (id) do nothing;
exception when others then
  raise notice 'Demo auth users were not created (%). Demo profiles will be skipped.', sqlerrm;
end;
$$;

/* ---------------------------- demo profiles ------------------------------ */

insert into public.profiles (
  id, name, email, role, skills, looking_for, goal, hours, city,
  languages, bio, interests, is_complete, show_traits, metrics
)
values
  (
    '11111111-1111-4111-8111-111111111101', 'ნინო ბერიძე', 'nino.demo@cofoundlab.app',
    'დიზაინერი',
    array['Figma', 'UX Research', 'ბრენდინგი', 'ვიზუალური იდენტობა'],
    array['დეველოპერი', 'ბიზნესი / პროდუქტი'],
    'ვეძებ იდეას', '10-20', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'პროდუქტის დიზაინერი 4 წლიანი გამოცდილებით. მიყვარს ადრეული პროტოტიპები და მომხმარებელთან საუბარი.',
    array['EdTech', 'სოციალური პროდუქტები'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111102', 'გიორგი კაპანაძე', 'giorgi.demo@cofoundlab.app',
    'დეველოპერი',
    array['React', 'TypeScript', 'Node.js', 'Supabase', 'PostgreSQL'],
    array['დიზაინერი', 'მარკეტერი'],
    'მაქვს იდეა', '20+', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'Full-stack დეველოპერი. ვაწყობ MVP-ებს სწრაფად და მიყვარს პროდუქტის გაშვება ერთ კვირაში.',
    array['FinTech', 'B2B SaaS'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111103', 'თამარ ლომიძე', 'tamar.demo@cofoundlab.app',
    'მარკეტერი',
    array['კონტენტი', 'Performance Marketing', 'SEO', 'ანალიტიკა'],
    array['დეველოპერი', 'დიზაინერი'],
    'მინდა გუნდში ჩართვა', '5-10', 'ბათუმი',
    array['ქართული', 'ინგლისური', 'რუსული'],
    'მარკეტინგის სპეციალისტი. ვაკეთებ ლენდინგებს, რომლებიც რეალურად აკეთებენ კონვერსიას.',
    array['მარკეტინგი', 'ტურიზმი'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111104', 'ლევან წიკლაური', 'levan.demo@cofoundlab.app',
    'ბიზნესი / პროდუქტი',
    array['პროდუქტის მენეჯმენტი', 'ბიზნეს მოდელი', 'მომხმარებლის ინტერვიუ', 'Roadmap'],
    array['დეველოპერი', 'მარკეტერი'],
    'მაქვს იდეა', '10-20', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'პროდუქტის მენეჯერი. მაქვს იდეა სტუდენტური ფინანსებისთვის და ვეძებ ტექნიკურ პარტნიორს.',
    array['FinTech', 'EdTech'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111105', 'ანა მჭედლიშვილი', 'ana.demo@cofoundlab.app',
    'დეველოპერი',
    array['React Native', 'TypeScript', 'Firebase', 'API ინტეგრაცია'],
    array['დიზაინერი', 'ბიზნესი / პროდუქტი'],
    'ვეძებ იდეას', '10-20', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'მობილური აპლიკაციების დეველოპერი. მაინტერესებს ჯანმრთელობისა და ჩვევების პროდუქტები.',
    array['HealthTech', 'ჩვევები'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111106', 'სანდრო ღვინიაშვილი', 'sandro.demo@cofoundlab.app',
    'დიზაინერი',
    array['Figma', 'მოძრაობის დიზაინი', 'ილუსტრაცია'],
    array['დეველოპერი', 'მარკეტერი'],
    'მინდა გუნდში ჩართვა', '5-10', 'ქუთაისი',
    array['ქართული'],
    'ვიზუალური დიზაინერი. მიყვარს ბრენდის ისტორიის თხრობა და მცირე გუნდებში მუშაობა.',
    array['ბრენდინგი', 'კაფეები'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111107', 'მარიამ ჯიშკარიანი', 'mariam.demo@cofoundlab.app',
    'მარკეტერი',
    array['Growth', 'Email Marketing', 'კონტენტ სტრატეგია', 'A/B ტესტები', 'ანალიტიკა'],
    array['დეველოპერი', 'ბიზნესი / პროდუქტი'],
    'ვეძებ იდეას', '10-20', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'Growth მარკეტერი. ვზომავ ყველაფერს და ვეძებ პროდუქტს, სადაც ზრდა მონაცემებით იმართება.',
    array['SaaS', 'ანალიტიკა'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111108', 'დავით ხარაძე', 'davit.demo@cofoundlab.app',
    'ბიზნესი / პროდუქტი',
    array['გაყიდვები', 'ბიზნეს განვითარება', 'ფინანსური მოდელი', 'პრეზენტაცია'],
    array['დეველოპერი', 'დიზაინერი'],
    'ვეძებ იდეას', '20+', 'თბილისი',
    array['ქართული', 'ინგლისური', 'გერმანული'],
    'ბიზნესის განვითარების კონსულტანტი. მინდა პროდუქტი, რომელსაც რეალური მომხმარებელი ჰყავს.',
    array['B2B', 'აგროტექი'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111109', 'ნიკა ბაქრაძე', 'nika.demo@cofoundlab.app',
    'დეველოპერი',
    array['Python', 'FastAPI', 'მონაცემთა ბაზები', 'AI ინტეგრაცია'],
    array['დიზაინერი', 'მარკეტერი'],
    'მინდა გუნდში ჩართვა', '5-10', 'დისტანციურად',
    array['ქართული', 'ინგლისური'],
    'Backend დეველოპერი. ვმუშაობ დისტანციურად და მაინტერესებს AI-ზე დაფუძნებული ინსტრუმენტები.',
    array['AI', 'ავტომატიზაცია'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  ),
  (
    '11111111-1111-4111-8111-111111111110', 'ელენე სალაძე', 'elene.demo@cofoundlab.app',
    'სხვა',
    array['მომხმარებლის კვლევა', 'ინტერვიუები', 'სერვის დიზაინი', 'დოკუმენტაცია'],
    array['დეველოპერი', 'ბიზნესი / პროდუქტი'],
    'ვეძებ იდეას', '5-10', 'თბილისი',
    array['ქართული', 'ინგლისური'],
    'სერვის დიზაინერი და მკვლევარი. ვაკეთებ ინტერვიუებს და ვაქცევ მათ პროდუქტის გადაწყვეტილებებად.',
    array['სოციალური გავლენა', 'კვლევა'], true, true,
    '{"sprints": 0, "tasks_done": 0, "completion": null, "on_time": null}'::jsonb
  )
on conflict (id) do update set
  name = excluded.name,
  email = excluded.email,
  role = excluded.role,
  skills = excluded.skills,
  looking_for = excluded.looking_for,
  goal = excluded.goal,
  hours = excluded.hours,
  city = excluded.city,
  languages = excluded.languages,
  bio = excluded.bio,
  interests = excluded.interests,
  is_complete = excluded.is_complete,
  show_traits = excluded.show_traits;

/* ---------------------------- task templates ----------------------------- */

insert into public.task_templates (id, area, title, summary, stages)
values
  (
    'landing-test', 'მარკეტინგი',
    'ლენდინგის ტესტი',
    'გამოგონილი პროდუქტის ლენდინგი და ინტერესის ტესტი 10 ადამიანზე.',
    '[
      {"title": "აუდიტორიის აღწერა", "outcome": "ვის ვყიდით და რა ტკივილს ვხსნით"},
      {"title": "შეტყობინება და ტექსტი", "outcome": "ერთი წინადადება + ლენდინგის ტექსტი"},
      {"title": "ლენდინგი", "outcome": "გამოქვეყნებული ერთგვერდიანი ლენდინგი"},
      {"title": "ტესტი და დასკვნა", "outcome": "10 საუბრის შედეგი და გადაწყვეტილება"}
    ]'::jsonb
  ),
  (
    'edtech-micro', 'EdTech',
    'მიკრო-გაკვეთილი',
    '5-წუთიანი ინტერაქტიული გაკვეთილის პროტოტიპი და 5 მომხმარებლის გამოხმაურება.',
    '[
      {"title": "სასწავლო მიზანი", "outcome": "რას ისწავლის მომხმარებელი 5 წუთში"},
      {"title": "სცენარი", "outcome": "ნაბიჯების სცენარი და კითხვები"},
      {"title": "პროტოტიპი", "outcome": "მუშა ინტერაქტიული გაკვეთილი"},
      {"title": "ტესტი 5 მომხმარებელზე", "outcome": "გამოხმაურება და შესწორებები"}
    ]'::jsonb
  ),
  (
    'fintech-budget', 'FinTech',
    'სტუდენტური ბიუჯეტი',
    'სტუდენტური ბიუჯეტის კალკულატორის კონცეფცია, დიზაინი და მუშა ვერსია.',
    '[
      {"title": "კონცეფცია", "outcome": "მომხმარებელი, მოდელი და ძირითადი ფუნქცია"},
      {"title": "დიზაინი", "outcome": "ეკრანები და მონაცემების ნაკადი"},
      {"title": "მუშა ვერსია", "outcome": "კალკულატორი, რომელიც ითვლის"},
      {"title": "ვალიდაცია", "outcome": "3 სტუდენტის გამოხმაურება"}
    ]'::jsonb
  ),
  (
    'brand-sprint', 'ბრენდინგი',
    'ბრენდ სპრინტი',
    'გამოგონილი კაფეს სახელი, ვიზუალური მიმართულება და 3 პოსტი.',
    '[
      {"title": "სახელი", "outcome": "3 ვარიანტი და ერთი არჩეული"},
      {"title": "ვიზუალური მიმართულება", "outcome": "ფერები, ტიპოგრაფია, ტონი"},
      {"title": "3 პოსტი", "outcome": "სოციალური მედიის სამი მაკეტი"},
      {"title": "პრეზენტაცია", "outcome": "ერთგვერდიანი ბრენდ რეზიუმე"}
    ]'::jsonb
  ),
  (
    'market-research', 'ბიზნესი',
    'სწრაფი ბაზრის კვლევა',
    'ნიშის მოკლე ანალიზი: ზომა, კონკურენტები, 5 ინტერვიუ.',
    '[
      {"title": "ნიშის აღწერა", "outcome": "სამიზნე სეგმენტი და ზომა"},
      {"title": "კონკურენტები", "outcome": "5 კონკურენტის შედარება"},
      {"title": "5 ინტერვიუ", "outcome": "პასუხები და პატერნები"},
      {"title": "დასკვნა", "outcome": "გადაწყვეტილება: ღირს თუ არა"}
    ]'::jsonb
  )
on conflict (id) do update set
  area = excluded.area,
  title = excluded.title,
  summary = excluded.summary,
  stages = excluded.stages;

commit;
