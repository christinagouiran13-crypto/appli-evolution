-- =====================================================================
-- Équipe : Calendly de chaque coach, cavalières suivies par une coach
-- de l'équipe, messages de réservation et rappels automatiques,
-- suivi des séances pour la rémunération.
-- =====================================================================

-- Une coach de l'équipe garde un espace cavalière actif
update public.profiles set status = 'active' where team_coach and status <> 'archived';
create or replace function public.make_team_coach(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_head_coach() then raise exception 'Réservé à Christina'; end if;
  update profiles set role = 'coach', team_coach = true, status = 'active', program = null, program_start = null,
    is_junior = false, pause_until = null
  where id = uid and role = 'rider';
end $$;

alter table public.profiles add column if not exists calendly_url text;          -- lien Calendly d'une coach
alter table public.profiles add column if not exists assigned_coach uuid references public.profiles (id) on delete set null; -- coach des séances d'une cavalière
alter table public.sessions add column if not exists coach_id uuid references public.profiles (id) on delete set null;      -- qui fait la séance
alter table public.app_settings add column if not exists team_session_rate int not null default 40;

-- Une coach de l'équipe peut renseigner son propre lien Calendly (pas son rôle)
-- (la mise à jour de son profil passe déjà par la politique « soi-même »)

-- Lien de réservation à utiliser pour une cavalière
create or replace function public.booking_url(rider uuid, bilan boolean default false)
returns text language plpgsql stable security definer set search_path = public as $$
declare st record; c record;
begin
  if auth.uid() is distinct from rider and not public.is_coach() then raise exception 'Accès refusé'; end if;
  select calendly_url, calendly_bilan_url into st from app_settings limit 1;
  if bilan then return coalesce(nullif(st.calendly_bilan_url, ''), st.calendly_url); end if;
  select co.calendly_url into c from profiles r join profiles co on co.id = r.assigned_coach where r.id = rider;
  return coalesce(nullif(c.calendly_url, ''), st.calendly_url);
end $$;
grant execute on function public.booking_url(uuid, boolean) to authenticated;

-- Prénom de la coach d'une séance (pour les messages)
create or replace function public.session_coach_name(sid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select first_name from profiles where id = s.coach_id), (select first_name from profiles where id = public.coach_id()))
  from sessions s where s.id = sid
$$;

-- Messages automatiques de séance
insert into public.auto_messages (code, label, body, sort) values
  ('session_booked', 'Séance réservée (confirmation avec le lien)',
   'C''est noté {prenom} ! Ta séance {numero} avec {coach} est réservée {quand}. {lien}', 11),
  ('hour_session', '1 heure avant une séance',
   'Ta séance avec {coach} commence dans 1 heure, {prenom}. {lien}', 12)
on conflict (code) do nothing;
update public.auto_messages set body = 'Petit rappel {prenom} : ta séance avec {coach}, c''est demain à {heure}. {lien}'
where code = 'eve_session' and body = 'Petit rappel {prenom} : notre séance, c''est demain à {heure}. {lien}';

-- Seules les coachs changent la coach attitrée d'une cavalière
create or replace function public.guard_assigned_coach() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_coach()
     and (new.assigned_coach is distinct from old.assigned_coach or new.calendly_url is distinct from old.calendly_url) then
    raise exception 'Seule la coach peut modifier ces informations.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_assigned on public.profiles;
create trigger profiles_guard_assigned before update on public.profiles
  for each row execute function public.guard_assigned_coach();
