-- 0011: "რას ეძებ" now has two options; map the three old values onto them.
update public.profiles set goal = 'ვეძებ გუნდის წევრს' where goal = 'მაქვს იდეა';
update public.profiles set goal = 'მინდა გუნდში გაწევრიანება' where goal in ('ვეძებ იდეას', 'მინდა გუნდში ჩართვა');
update public.profiles
  set filters = filters - 'goal'
  where filters ? 'goal' and filters ->> 'goal' not in ('ვეძებ გუნდის წევრს', 'მინდა გუნდში გაწევრიანება');
select goal, count(*) from public.profiles group by goal;
