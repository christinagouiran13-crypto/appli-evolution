-- =====================================================================
-- Coachs de l'équipe (ex. : Angélique) et comptes rendus de séance.
-- Une coach d'équipe voit les fiches et les séances des cavalières et
-- envoie ses comptes rendus. Elle ne voit pas les conversations privées,
-- les notes privées de Christina, ni les réglages.
-- =====================================================================
alter table public.profiles add column if not exists team_coach boolean not null default false;

create or replace function public.is_head_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'coach' and not team_coach);
$$;

-- La coach principale reste celle qui envoie les messages automatiques
create or replace function public.coach_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where role = 'coach' and not team_coach order by created_at limit 1;
$$;

-- Seule la coach principale change le rôle d'un compte
create or replace function public.guard_team_coach() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_head_coach()
     and (new.role is distinct from old.role or new.team_coach is distinct from old.team_coach) then
    raise exception 'Seule Christina peut changer le rôle d''un compte.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_team on public.profiles;
create trigger profiles_guard_team before update on public.profiles
  for each row execute function public.guard_team_coach();

-- Passer une cliente en coach de l'équipe
create or replace function public.make_team_coach(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_head_coach() then raise exception 'Réservé à Christina'; end if;
  update profiles set role = 'coach', team_coach = true, program = null, program_start = null,
    is_junior = false, pause_until = null
  where id = uid and role = 'rider';
end $$;
grant execute on function public.make_team_coach(uuid) to authenticated;

-- Conversations privées, notes privées, réglages, messages auto : coach principale uniquement
drop policy if exists "messages: lecture" on public.messages;
create policy "messages: lecture" on public.messages for select using (
  public.is_head_coach()
  or (thread_rider_id is null and public.is_member())
  or thread_rider_id = auth.uid()
);
drop policy if exists "messages: envoi" on public.messages;
create policy "messages: envoi" on public.messages for insert with check (
  sender_id = auth.uid() and (
    public.is_head_coach()
    or (thread_rider_id is null and public.is_member())
    or (thread_rider_id = auth.uid() and public.is_active_rider())
  )
);
drop policy if exists "messages: coach modifie (épingler)" on public.messages;
create policy "messages: coach modifie (épingler)" on public.messages for update using (public.is_head_coach());
drop policy if exists "messages: supprimer le sien" on public.messages;
create policy "messages: supprimer le sien" on public.messages for delete using (sender_id = auth.uid() or public.is_head_coach());

drop policy if exists "notes privées: coach uniquement" on public.coach_notes;
create policy "notes privées: coach uniquement" on public.coach_notes for all using (public.is_head_coach()) with check (public.is_head_coach());
drop policy if exists "réglages: coach" on public.app_settings;
create policy "réglages: coach" on public.app_settings for update using (public.is_head_coach());
drop policy if exists "auto: coach" on public.auto_messages;
create policy "auto: coach" on public.auto_messages for all using (public.is_head_coach()) with check (public.is_head_coach());
drop policy if exists "réponses types: coach" on public.quick_replies;
create policy "réponses types: coach" on public.quick_replies for all using (public.is_head_coach()) with check (public.is_head_coach());

-- ---------------------------------------------------------------------
-- Comptes rendus de séance
-- ---------------------------------------------------------------------
create table if not exists public.session_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions (id) on delete cascade,
  rider_id uuid not null references public.profiles (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  attention_score text,      -- séance concentration : score au test d'attention
  liked text,                -- ce que la cliente a aimé
  implemented text,          -- ce qu'elle a mis en place
  stop_answer text,          -- va-t-elle utiliser le STOP ? (oui / non / peut-être)
  action_plan text,          -- séance plan d'action
  notes text,                -- remarques libres
  read_at timestamptz,       -- lu par Christina
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.session_reports enable row level security;
drop policy if exists "comptes rendus: coachs" on public.session_reports;
create policy "comptes rendus: coachs" on public.session_reports for all using (public.is_coach()) with check (public.is_coach());

-- Christina est prévenue quand une coach de l'équipe envoie un compte rendu
create or replace function public.on_session_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; r record; s record;
begin
  select first_name, team_coach into a from profiles where id = new.author_id;
  if not coalesce(a.team_coach, false) then return new; end if;
  select first_name, last_name into r from profiles where id = new.rider_id;
  select number, theme into s from sessions where id = new.session_id;
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', public.coach_id(),
    'title', 'Compte rendu de ' || coalesce(a.first_name, 'l''équipe'),
    'body', coalesce(r.first_name, '') || ' · séance ' || coalesce(s.number::text, '') || ' ' || coalesce(s.theme, ''),
    'url', '/coach/cliente/' || new.rider_id || '?onglet=seances'));
  return new;
end $$;
drop trigger if exists session_reports_notify on public.session_reports;
create trigger session_reports_notify after insert on public.session_reports
  for each row execute function public.on_session_report();

-- Christina est prévenue quand une coach de l'équipe fixe la date d'un bilan
create or replace function public.on_bilan_scheduled() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record; r record;
begin
  if new.scheduled_at is null or new.scheduled_at is not distinct from old.scheduled_at then return new; end if;
  if new.theme <> 'Bilan' then return new; end if;
  select first_name, team_coach into a from profiles where id = auth.uid();
  if not coalesce(a.team_coach, false) then return new; end if;
  select first_name into r from profiles where id = new.rider_id;
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', public.coach_id(),
    'title', 'Bilan à ton agenda',
    'body', coalesce(r.first_name, '') || ' : bilan le ' || to_char(new.scheduled_at at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI') || ' (noté par ' || coalesce(a.first_name, 'l''équipe') || ')',
    'url', '/coach/cliente/' || new.rider_id || '?onglet=seances'));
  return new;
end $$;
drop trigger if exists sessions_bilan_scheduled on public.sessions;
create trigger sessions_bilan_scheduled after update of scheduled_at on public.sessions
  for each row execute function public.on_bilan_scheduled();

-- Pastille : une coach d'équipe ne compte pas les conversations privées
create or replace function public.unread_count(uid uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare me record; n int;
begin
  if auth.uid() is not null and auth.uid() <> uid then
    raise exception 'Accès refusé';
  end if;
  select * into me from profiles where id = uid;
  if not found then return 0; end if;
  select count(*) into n
  from messages m
  left join read_state r on r.user_id = uid and r.thread = coalesce(m.thread_rider_id::text, 'group')
  where m.sender_id is distinct from uid
    and m.created_at > coalesce(r.last_read_at, me.created_at)
    and (
      (m.thread_rider_id is null and me.status in ('active', 'alumni'))
      or m.thread_rider_id = uid
      or (me.role = 'coach' and not me.team_coach and m.thread_rider_id is not null)
    );
  return n;
end $$;
