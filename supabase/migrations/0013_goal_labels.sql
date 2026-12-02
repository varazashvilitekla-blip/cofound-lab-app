-- 0013: clearer goal labels (who has the idea vs who wants to join).
update public.profiles set goal = 'მაქვს იდეა, ვეძებ გუნდს' where goal = 'ვეძებ გუნდის წევრს';
update public.profiles set goal = 'მინდა სხვის პროექტში ჩართვა' where goal = 'მინდა გუნდში გაწევრიანება';
update public.profiles set filters = filters - 'goal'
  where filters ? 'goal' and filters ->> 'goal' not in ('მაქვს იდეა, ვეძებ გუნდს', 'მინდა სხვის პროექტში ჩართვა');
select goal, count(*) from public.profiles group by goal;
