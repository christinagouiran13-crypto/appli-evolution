-- =====================================================================
-- Christina est prévenue quand une cliente remplit quelque chose :
-- check-in, objectifs, routine, débrief, feedback, nouveau concours.
-- Une seule notification par cliente et par sujet toutes les 3 heures
-- (les objectifs s'enregistrent au fil de la saisie).
-- =====================================================================
create table if not exists private.coach_activity_log (
  rider_id uuid not null,
  kind text not null,
  sent_at timestamptz not null default now(),
  primary key (rider_id, kind)
);

create or replace function public.notify_coach_activity(rider uuid, p_kind text, what text, url text)
returns void language plpgsql security definer set search_path = public, private as $$
declare r record; last timestamptz;
begin
  -- Seulement quand c'est la cliente elle-même qui remplit
  if auth.uid() is null or auth.uid() <> rider then return; end if;
  select first_name, role into r from profiles where id = rider;
  if r.role is distinct from 'rider' or public.coach_id() is null then return; end if;
  select l.sent_at into last from private.coach_activity_log l where l.rider_id = rider and l.kind = p_kind;
  if last is not null and last > now() - interval '3 hours' then return; end if;
  insert into private.coach_activity_log (rider_id, kind, sent_at) values (rider, p_kind, now())
    on conflict (rider_id, kind) do update set sent_at = now();
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', public.coach_id(), 'pref', 'activity',
    'title', coalesce(r.first_name, 'Une cliente'), 'body', what, 'url', url));
exception when others then
  -- Une notification ratée ne doit jamais empêcher la cliente d'enregistrer
  raise warning 'notify_coach_activity: %', sqlerrm;
end $$;

create or replace function public.on_rider_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text := '/coach/cliente/' || new.rider_id || '?onglet=';
begin
  case tg_table_name
    when 'checkins' then
      perform public.notify_coach_activity(new.rider_id, 'checkin', 'A fait son check-in de la semaine ✅', base || 'suivi');
    when 'weekly_goals' then
      perform public.notify_coach_activity(new.rider_id, 'goals', 'A noté ses objectifs de la semaine 🎯', base || 'objectifs');
    when 'routines' then
      if tg_op = 'UPDATE' and new.steps is not distinct from old.steps then return new; end if;
      perform public.notify_coach_activity(new.rider_id, 'routine', 'A modifié sa routine', base || 'routine');
    when 'debriefs' then
      perform public.notify_coach_activity(new.rider_id, 'debrief', 'A fait son débrief de concours 📝', base || 'debriefs');
    when 'competition_feedback' then
      perform public.notify_coach_activity(new.rider_id, 'feedback', 'A rempli son feedback de concours 📝', base || 'debriefs');
    when 'competitions' then
      perform public.notify_coach_activity(new.rider_id, 'competition',
        'A ajouté un concours : ' || coalesce(nullif(new.event, ''), nullif(new.location, ''), 'concours') || ' le ' || to_char(new.date, 'DD/MM'),
        base || 'suivi');
  end case;
  return new;
end $$;

drop trigger if exists checkins_activity on public.checkins;
create trigger checkins_activity after insert on public.checkins for each row execute function public.on_rider_activity();
drop trigger if exists weekly_goals_activity on public.weekly_goals;
create trigger weekly_goals_activity after insert or update on public.weekly_goals for each row execute function public.on_rider_activity();
drop trigger if exists routines_activity on public.routines;
create trigger routines_activity after update of steps on public.routines for each row execute function public.on_rider_activity();
drop trigger if exists debriefs_activity on public.debriefs;
create trigger debriefs_activity after insert on public.debriefs for each row execute function public.on_rider_activity();
drop trigger if exists feedback_activity on public.competition_feedback;
create trigger feedback_activity after insert on public.competition_feedback for each row execute function public.on_rider_activity();
drop trigger if exists competitions_activity on public.competitions;
create trigger competitions_activity after insert on public.competitions for each row execute function public.on_rider_activity();

-- Objectif de finalité noté ou changé par la cliente
create or replace function public.on_final_goal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.season_goal is distinct from old.season_goal and coalesce(new.season_goal, '') <> '' then
    perform public.notify_coach_activity(new.id, 'final_goal', 'A noté son objectif de finalité : ' || left(new.season_goal, 80),
      '/coach/cliente/' || new.id || '?onglet=objectifs');
  end if;
  return new;
end $$;
drop trigger if exists profiles_final_goal on public.profiles;
create trigger profiles_final_goal after update of season_goal on public.profiles for each row execute function public.on_final_goal();
