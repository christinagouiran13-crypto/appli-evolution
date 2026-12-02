-- =====================================================================
-- À partir du 1er janvier 2027 : les séances 2 et 5 (Starter 90, hors
-- juniors) se réservent automatiquement sur l'agenda de la coach de
-- l'équipe. Avant cette date, rien ne change.
-- Une coach attitrée choisie dans la fiche reste prioritaire.
-- =====================================================================
alter table public.app_settings add column if not exists team_session_numbers int[] not null default '{2,5}';
alter table public.app_settings add column if not exists team_sessions_from date not null default '2027-01-01';
alter table public.app_settings add column if not exists team_session_coach uuid references public.profiles (id) on delete set null;

-- Coach de la prochaine séance à réserver d'une cavalière (null = Christina)
create or replace function public.next_session_coach(rider uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare st record; r record; nxt record; team uuid;
begin
  select * into st from app_settings limit 1;
  select * into r from profiles where id = rider;
  select number, theme into nxt from sessions s
    where s.rider_id = rider and not s.done and s.booked_at is null and s.scheduled_at is null
    order by s.number nulls last limit 1;
  if nxt.theme = 'Bilan' then return null; end if;
  if r.assigned_coach is not null then return r.assigned_coach; end if;
  if r.program = 'starter90' and not r.is_junior and current_date >= st.team_sessions_from
     and nxt.number = any (st.team_session_numbers) then
    team := coalesce(st.team_session_coach,
      (select id from profiles where role = 'coach' and team_coach and status = 'active' order by created_at limit 1));
    return team;
  end if;
  return null;
end $$;

create or replace function public.booking_url(rider uuid, bilan boolean default false)
returns text language plpgsql stable security definer set search_path = public as $$
declare st record; c text;
begin
  if auth.uid() is distinct from rider and not public.is_coach() then raise exception 'Accès refusé'; end if;
  select calendly_url, calendly_bilan_url into st from app_settings limit 1;
  if bilan then return coalesce(nullif(st.calendly_bilan_url, ''), st.calendly_url); end if;
  select calendly_url into c from profiles where id = public.next_session_coach(rider);
  return coalesce(nullif(c, ''), st.calendly_url);
end $$;
revoke execute on function public.next_session_coach(uuid) from public, anon;
grant execute on function public.next_session_coach(uuid) to authenticated, service_role;
