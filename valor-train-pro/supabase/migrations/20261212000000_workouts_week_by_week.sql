-- Workouts unlock week by week (Michael, 12/12/2026 call): a family sees a program week only once it starts, so
-- nobody can screenshot all 8 or 12 weeks and quit. Week by week (not day by day) so athletes can plan their own lift days.
-- A family reads a coach workout when the athlete is enrolled (unchanged) AND its date is on or before this
-- Sunday, Pacific time. Past weeks stay readable (their logs and Progress point at them); the app itself only
-- lists the current week. Staff (workouts_admin_all) and the family's own custom workouts (workouts_owner_all)
-- are not affected.
create or replace function public.valor_week_end()
returns date language sql stable set search_path = public as $$
  select (date_trunc('week', now() at time zone 'America/Los_Angeles'))::date + 6
$$;

drop policy if exists workouts_athlete_family_read on public.workouts;
create policy workouts_athlete_family_read on public.workouts for select
  using (athlete_id is not null and public.is_my_athlete(athlete_id) and public.athlete_enrolled(athlete_id)
         and date <= public.valor_week_end());
