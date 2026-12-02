-- =====================================================================
-- Une coach de l'équipe garde son espace personnel de cavalière,
-- avec toutes les fonctionnalités (sans les messages automatiques :
-- le planificateur ne traite que les clientes).
-- =====================================================================
create or replace function public.is_active_rider() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and status = 'active' and (role = 'rider' or team_coach));
$$;

create or replace function public.complete_module() returns void
language plpgsql security definer set search_path = public as $$
begin
  update profiles set modules_done = modules_done + 1 where id = auth.uid() and status = 'active' and (role = 'rider' or team_coach);
  perform award_badge(auth.uid(), 'module');
end $$;

-- Christina est aussi prévenue de son activité personnelle
create or replace function public.notify_coach_activity(rider uuid, p_kind text, what text, url text)
returns void language plpgsql security definer set search_path = public, private as $$
declare r record; last timestamptz;
begin
  if auth.uid() is null or auth.uid() <> rider then return; end if;
  select first_name, role, team_coach into r from profiles where id = rider;
  if not (r.role = 'rider' or coalesce(r.team_coach, false)) or public.coach_id() is null then return; end if;
  select l.sent_at into last from private.coach_activity_log l where l.rider_id = rider and l.kind = p_kind;
  if last is not null and last > now() - interval '3 hours' then return; end if;
  insert into private.coach_activity_log (rider_id, kind, sent_at) values (rider, p_kind, now())
    on conflict (rider_id, kind) do update set sent_at = now();
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', public.coach_id(), 'pref', 'activity',
    'title', coalesce(r.first_name, 'Une cliente'), 'body', what, 'url', url));
exception when others then
  raise warning 'notify_coach_activity: %', sqlerrm;
end $$;
