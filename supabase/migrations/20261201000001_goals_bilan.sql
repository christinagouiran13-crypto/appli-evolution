-- =====================================================================
-- Objectifs à 3 niveaux (finalité, processus, semaine) et séance 6
-- « Bilan » (appel de 15 min avec Christina) pour Starter 90.
-- =====================================================================

-- Objectifs de processus de fond (liste gardée d'une semaine à l'autre)
alter table public.profiles add column if not exists process_goals jsonb not null default '[]';

-- Starter 90 : 6e séance « Bilan »
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}');
  is_first boolean := not exists (select 1 from profiles where role = 'coach');
  prog text := nullif(meta->>'program', '');
  st text := coalesce(nullif(meta->>'status', ''), 'active');
begin
  if prog = 'termine' then prog := null; st := 'alumni'; end if;
  insert into profiles (id, role, email, first_name, last_name, gender, program, program_start, status,
                        is_junior, parent_name, parent_email, parent_consent_at, activated_at, self_signup)
  values (
    new.id,
    case when is_first then 'coach'::user_role else 'rider'::user_role end,
    new.email,
    coalesce(meta->>'first_name', case when is_first then 'Christina' else '' end),
    coalesce(meta->>'last_name', ''),
    coalesce(nullif(meta->>'gender', ''), 'f'),
    case when is_first then null when st = 'alumni' then prog::program_kind else coalesce(prog, 'starter90')::program_kind end,
    case when is_first then null else coalesce(nullif(meta->>'program_start', '')::date, current_date) end,
    case when is_first then 'active'::member_status else st::member_status end,
    coalesce((meta->>'is_junior')::boolean, false),
    meta->>'parent_name',
    meta->>'parent_email',
    case when (meta->>'parent_consent')::boolean then now() end,
    case when is_first then now() end,
    coalesce((meta->>'self_signup')::boolean, false)
  );
  if not is_first then
    insert into routines (rider_id) values (new.id);
    if st = 'active' and coalesce((meta->>'is_junior')::boolean, false) then
      -- Junior 90 : 6 séances
      insert into sessions (rider_id, number, theme)
      select new.id, n, t from unnest(array['Où j''en suis', 'Mes objectifs', 'Ma concentration', 'Ma confiance en moi', 'Mes émotions', 'Mon plan d''action']) with ordinality as x(t, n);
    elsif st = 'active' and coalesce(prog, 'starter90') = 'starter90' then
      insert into sessions (rider_id, number, theme)
      select new.id, n, t from unnest(array['Objectifs', 'Concentration', 'Confiance en soi', 'Gestion des émotions', 'Plan d''action', 'Bilan']) with ordinality as x(t, n);
    end if;
  end if;
  return new;
end $$;

-- Passage Junior ↔ Starter : 6 séances dans les deux cas
create or replace function public.set_junior(rider uuid, junior boolean, parent_ok boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare themes text[];
begin
  if not public.is_coach() then raise exception 'Réservé à la coach'; end if;
  update profiles set
    is_junior = junior,
    program = case when junior then 'starter90'::program_kind else program end,
    parent_consent_at = case when junior and parent_ok then coalesce(parent_consent_at, now()) else parent_consent_at end
  where id = rider and role = 'rider';

  themes := case when junior
    then array['Où j''en suis', 'Mes objectifs', 'Ma concentration', 'Ma confiance en moi', 'Mes émotions', 'Mon plan d''action']
    else array['Objectifs', 'Concentration', 'Confiance en soi', 'Gestion des émotions', 'Plan d''action', 'Bilan'] end;

  update sessions s set theme = themes[s.number]
  where s.rider_id = rider and not s.done and s.booked_at is null and s.scheduled_at is null
    and s.number between 1 and array_length(themes, 1);
  delete from sessions s
  where s.rider_id = rider and not s.done and s.booked_at is null and s.scheduled_at is null
    and s.number > array_length(themes, 1);
  insert into sessions (rider_id, number, theme)
  select rider, n, themes[n] from generate_series(1, array_length(themes, 1)) n
  where not exists (select 1 from sessions s where s.rider_id = rider and s.number = n);
end $$;

-- Cavalières Starter 90 déjà inscrites : ajout de la séance 6
insert into public.sessions (rider_id, number, theme)
select p.id, 6, 'Bilan' from public.profiles p
where p.role = 'rider' and p.program = 'starter90' and not p.is_junior and p.status = 'active'
  and exists (select 1 from public.sessions s where s.rider_id = p.id)
  and not exists (select 1 from public.sessions s where s.rider_id = p.id and s.number = 6);

-- Lien Calendly dédié au bilan (optionnel : sinon le lien habituel)
alter table public.app_settings add column if not exists calendly_bilan_url text;
