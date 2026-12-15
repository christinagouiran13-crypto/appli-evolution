-- =====================================================================
-- Level Up Junior : 3 mois, 3 séances (une par mois), une mission
-- tous les 15 jours (6 missions). Activé par Christina seule, depuis
-- l'onglet Gestion ; la première mission part le jour de l'activation.
-- =====================================================================

-- Chaque mission appartient à un programme : Junior 90 ou Level Up Junior
alter table public.junior_missions add column if not exists program text not null default 'starter90'
  check (program in ('starter90', 'levelup180'));

insert into public.junior_missions (position, program, title, body, after_message)
select * from (values
  (0, 'levelup180', 'Mission 1 · Je rencontre mon lion', 'Coucou championne ! Tu te souviens du lion ? C''est ta peur. Il n''est pas méchant, il veut juste te protéger… mais parfois il rugit trop fort. Avant de le dompter, il faut apprendre à le connaître.
Ta mission : à chaque cours ou concours de ces 15 jours, note la force de ton lion de 1 à 10 (1 = il dort, 10 = il rugit très fort) :
• avant de monter à cheval
• au moment d''entrer en piste
• après ton parcours
Ce que tu m''envoies : une photo de tes notes ou un petit vocal. Dis-moi aussi à quel moment il rugit le plus fort.', 'Coucou {prenom} ! Bienvenue dans Level Up Junior 🦁 Voici ta toute première mission.'),
  (1, 'levelup180', 'Mission 2 · Le portrait de mon lion', 'Maintenant que tu sais quand ton lion se réveille, on va le dessiner !
Ta mission :
• Dessine ton lion quand il rugit très fort. À quoi il ressemble ? Il est grand ? Il a quelle couleur ?
• Dessine-le aussi quand il est calme et qu''il fait la sieste.
• Écris à côté ce qui le réveille (par exemple : « quand je vois le gros oxer », « quand maman me regarde », « quand je pense à la chute »).
Ce que tu m''envoies : une photo de tes deux dessins.
🏅 Bravo, tu as gagné ton premier niveau : LIONCEAU !', 'Coucou {prenom} ! Voici ta nouvelle mission 🎨'),
  (2, 'levelup180', 'Mission 3 · Le singe prend les rênes', 'Le singe, c''est la partie de toi qui réfléchit. Quand le lion rugit, c''est le singe qui doit garder les rênes ! Pour ça, il a besoin d''une phrase magique.
Ta mission :
• Choisis TA phrase magique, une phrase courte qui te donne de la force (par exemple : « Je suis prête », « Mon poney et moi, on est une équipe », « Je regarde loin et j''avance »).
• Dis-la dans ta tête avant chaque cours, au paddock et juste avant d''entrer en piste.
Ce que tu m''envoies : un vocal où tu me dis ta phrase magique, et raconte-moi si elle t''a aidée.', 'Coucou {prenom} ! Voici ta nouvelle mission 🐒'),
  (3, 'levelup180', 'Mission 4 · Le souffle qui calme le lion', 'Quand le lion rugit, ton cœur va vite et ton corps se crispe. Ton cheval le sent ! On va apprendre au singe à calmer le lion avec la respiration du ballon.
Ta mission :
• Inspire par le nez en gonflant ton ventre comme un ballon 🎈 (compte jusqu''à 4).
• Souffle tout doucement par la bouche comme pour éteindre une bougie (compte jusqu''à 6).
• Fais-le 3 fois de suite, avant de monter à cheval et juste avant d''entrer en piste.
• Entraîne-toi aussi le soir dans ton lit, pour que ça devienne facile.
Ce que tu m''envoies : ta note du lion de 1 à 10 avant et après la respiration.
🏅 Bravo, tu passes au niveau supérieur : LION !', 'Coucou {prenom} ! Voici ta nouvelle mission 🎈'),
  (4, 'levelup180', 'Mission 5 · Ma routine de championne', 'Les grandes championnes ont toutes une routine : les mêmes gestes à chaque concours, pour se sentir prêtes. C''est à toi de créer la tienne !
Ta mission : écris ou dessine ta routine en 3 parties :
• AVANT : ce que tu fais la veille et au paddock (ta phrase magique, ta respiration du ballon, une caresse à ton poney…)
• PENDANT : ce que tu fais dans ton parcours (regarder le prochain obstacle, respirer, sourire…)
• APRÈS : quoi que tu aies fait, tu trouves 3 choses que tu as bien faites.
Ce que tu m''envoies : une photo de ta routine.', 'Coucou {prenom} ! Voici ta nouvelle mission 📋'),
  (5, 'levelup180', 'Mission 6 · Je suis la reine de la piste', 'Dernière mission, et c''est la plus importante : tester ta routine pour de vrai !
Ta mission :
• Utilise ta routine complète en cours ou en concours.
• Après, remplis ton carnet de victoire : mes 3 réussites, ce que j''ai appris sur mon lion, et un message pour moi-même au prochain concours.
Ce que tu m''envoies : ton carnet de victoire. On en parle ensemble à notre dernière séance !
🏅 Félicitations, tu as gagné le niveau suprême : REINE DE LA PISTE !', 'Coucou {prenom} ! Voici ta dernière mission 👑')
) as v(position, program, title, body, after_message)
where not exists (select 1 from public.junior_missions where program = 'levelup180');

-- Durée d'un programme en semaines (Level Up Junior : 3 mois, comme Junior 90)
create or replace function public.program_weeks_of(prog public.program_kind, junior boolean)
returns int language sql stable security definer set search_path = public as $$
  select case
    when prog = 'levelup180' and junior then 12
    else coalesce((select (program_weeks->>(prog::text))::int from app_settings limit 1),
                  case when prog = 'starter90' then 12 else 26 end)
  end
$$;
grant execute on function public.program_weeks_of(public.program_kind, boolean) to authenticated, service_role;

-- Alertes de la coach : bonne date de fin pour Level Up Junior
create or replace function public.coach_alerts()
returns table (rider_id uuid, kind text, ref_key text, detail text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare th jsonb; weeks jsonb;
begin
  if not public.is_coach() then
    raise exception 'Réservé à la coach';
  end if;
  select thresholds, program_weeks into th, weeks from app_settings;

  return query
  with riders as (
    select * from profiles where role = 'rider' and status = 'active'
  ),
  last_ci as (
    select distinct on (c.rider_id) c.* from checkins c order by c.rider_id, c.week_start desc
  ),
  alerts as (
    -- URGENCE : demande d'aide pendant un concours
    select m.thread_rider_id as rider_id, 'urgent'::text as kind, m.id::text as ref_key,
           coalesce('URGENCE : ' || nullif(m.body, ''), 'URGENCE : a besoin de toi rapidement.') as detail,
           m.created_at
    from messages m
    where m.kind = 'urgent' and m.created_at > now() - interval '3 days'

    union all
    select l.rider_id, 'confidence_drop', l.id::text,
           format('Sa confiance est passée de %s à %s en deux semaines.', prev.confidence, l.confidence),
           l.created_at
    from last_ci l
    join lateral (
      select c.confidence from checkins c
      where c.rider_id = l.rider_id and c.week_start >= l.week_start - 14 and c.week_start < l.week_start
      order by c.confidence desc limit 1
    ) prev on true
    where prev.confidence - l.confidence >= (th->>'confidence_drop')::int
      and l.week_start >= public.week_start() - 7

    union all
    select l.rider_id, 'stress_high', l.id::text,
           format('Stress à %s/10 dans son dernier check-in.', l.stress), l.created_at
    from last_ci l
    where l.stress >= (th->>'stress_high')::int and l.week_start >= public.week_start() - 7

    union all
    select r.id, 'dropout', coalesce(l.id::text, 'none'),
           case when l.id is null then format('Aucun check-in depuis son arrivée (%s jours).', current_date - r.program_start)
                else format('Aucun check-in depuis %s jours.', (current_date - (l.created_at at time zone 'Europe/Paris')::date)) end,
           coalesce(l.created_at, r.created_at)
    from riders r
    left join last_ci l on l.rider_id = r.id
    where greatest(coalesce((l.created_at at time zone 'Europe/Paris')::date, r.program_start, r.created_at::date),
                   coalesce(r.pause_until + 1, '1970-01-01'::date))
          <= current_date - (th->>'no_checkin_days')::int
      -- pas d'alerte pendant une pause
      and not (r.pause_until is not null and r.pause_until >= current_date)
      -- pas de relance si l'accompagnement est terminé
      and not (r.program in ('starter90', 'levelup180') and r.program_start is not null
               and current_date > r.program_start + r.pause_days + (public.program_weeks_of(r.program, r.is_junior) * 7))

    union all
    select d.rider_id, 'debrief_unread', d.id::text,
           format('A envoyé un débrief (%s) le %s.', case when d.kind = 'cours' then 'cours' else 'concours' end, to_char(d.date, 'DD/MM')),
           d.created_at
    from debriefs d join riders r on r.id = d.rider_id
    where d.coach_read_at is null

    union all
    select m.thread_rider_id, 'message_waiting', m.id::text,
           'T''a écrit un message privé, encore sans réponse.', m.created_at
    from (
      select distinct on (thread_rider_id) * from messages
      where thread_rider_id is not null order by thread_rider_id, created_at desc
    ) m
    join riders r on r.id = m.thread_rider_id
    where m.sender_id = m.thread_rider_id and m.kind <> 'urgent'

    union all
    select a.rider_id, 'appointment', a.id::text,
           coalesce('Demande un rendez-vous : ' || nullif(a.note, ''), 'Demande un rendez-vous.'), a.created_at
    from appointment_requests a join riders r on r.id = a.rider_id
    where a.status = 'pending'

    union all
    select r.id, 'program_end', r.program::text || ':' || r.program_start::text,
           case when r.program = 'starter90'
                then format('Termine Starter 90 le %s : bilan à caler et Level Up à proposer.', to_char(r.program_start + r.pause_days + ((weeks->>'starter90')::int * 7), 'DD/MM'))
                when r.is_junior
                then format('Termine Level Up Junior le %s : dernière séance et bilan avec elle.', to_char(r.program_start + r.pause_days + (public.program_weeks_of(r.program, true) * 7), 'DD/MM'))
                else format('Termine Level Up 180 le %s : bilan à caler et Évolution Club à proposer.', to_char(r.program_start + r.pause_days + ((weeks->>'levelup180')::int * 7), 'DD/MM')) end,
           now()
    from riders r
    where r.program in ('starter90', 'levelup180')
      and r.program_start + r.pause_days + (public.program_weeks_of(r.program, r.is_junior) * 7) between current_date - 14 and current_date + (th->>'program_end_days')::int

    union all
    select d.rider_id, 'deletion', d.id::text, 'Demande la suppression de son compte et de ses données.', d.created_at
    from deletion_requests d
  )
  select a.rider_id, a.kind, a.ref_key, a.detail, a.created_at from alerts a
  where not exists (
    select 1 from alert_dismissals x where x.rider_id = a.rider_id and x.kind = a.kind and x.ref_key = a.ref_key
  )
  order by (a.kind = 'urgent') desc, a.created_at desc;
end $$;

-- Les missions Junior 90 restent envoyées après chaque séance (jamais celles de Level Up Junior)
create or replace function public.deliver_junior_mission(sid uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare s record; p record; tpl record; m record; txt text; n int;
begin
  select * into s from sessions where id = sid;
  if not found then return false; end if;
  select * into p from profiles where id = s.rider_id;
  if not p.is_junior or p.program <> 'starter90' or p.status <> 'active' or p.activated_at is null then return false; end if;
  select * into tpl from auto_messages where code = 'junior_mission' and enabled;
  if not found or public.coach_id() is null then return false; end if;
  select * into m from junior_missions where program = 'starter90' order by position, created_at
    offset greatest(coalesce(s.number, 1) - 1, 0) limit 1;
  if m.id is null then return false; end if;

  insert into auto_message_log (rider_id, code, ref_key) values (s.rider_id, 'junior_after', s.id::text)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;

  txt := public.fill_template(tpl.body, s.rider_id, jsonb_build_object(
    'message', public.fill_template(coalesce(nullif(m.after_message, ''), 'Coucou {prenom} ! Voici ta nouvelle mission.'), s.rider_id, '{}'::jsonb),
    'mission', m.title || coalesce(E'\n\n' || nullif(m.body, ''), ''),
    'numero', coalesce(s.number::text, '')));
  insert into messages (thread_rider_id, sender_id, kind, body) values (s.rider_id, public.coach_id(), 'auto', txt);
  insert into junior_mission_sent (rider_id, mission_id, session_id) values (s.rider_id, m.id, s.id) on conflict do nothing;
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', s.rider_id, 'pref', 'session',
    'title', 'Christina', 'body', left(txt, 120), 'url', '/indispensables'));
  return true;
end $$;
revoke execute on function public.deliver_junior_mission(uuid) from public, anon, authenticated;
grant execute on function public.deliver_junior_mission(uuid) to service_role;

-- Level Up Junior : la mission du moment (1 tous les 15 jours depuis le début), une seule fois.
-- Appelée par le planificateur ; renvoie true si une mission vient de partir.
create or replace function public.deliver_levelup_mission(rider uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare p record; tpl record; m record; txt text; n int; k int; days int;
begin
  select * into p from profiles where id = rider;
  if not found or not p.is_junior or p.program <> 'levelup180' or p.status <> 'active'
     or p.activated_at is null or p.program_start is null or p.program_start > current_date then return false; end if;
  if p.pause_until is not null and p.pause_until >= current_date then return false; end if;
  select * into tpl from auto_messages where code = 'junior_mission' and enabled;
  if not found or public.coach_id() is null then return false; end if;

  days := (current_date - p.program_start) - coalesce(p.pause_days, 0);
  k := least(greatest(days, 0) / 15, 5);  -- 0 = mission 1 … 5 = mission 6
  select * into m from junior_missions where program = 'levelup180' order by position, created_at offset k limit 1;
  if m.id is null then return false; end if;
  if exists (select 1 from junior_mission_sent where rider_id = rider and mission_id = m.id) then return false; end if;

  insert into auto_message_log (rider_id, code, ref_key) values (rider, 'levelup_mission', p.program_start::text || ':' || m.id::text)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return false; end if;

  txt := public.fill_template(tpl.body, rider, jsonb_build_object(
    'message', public.fill_template(coalesce(nullif(m.after_message, ''), 'Coucou {prenom} ! Voici ta nouvelle mission.'), rider, '{}'::jsonb),
    'mission', m.title || coalesce(E'\n\n' || nullif(m.body, ''), ''),
    'numero', ''));
  insert into messages (thread_rider_id, sender_id, kind, body) values (rider, public.coach_id(), 'auto', txt);
  insert into junior_mission_sent (rider_id, mission_id) values (rider, m.id) on conflict do nothing;
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', rider, 'pref', 'session',
    'title', 'Christina', 'body', left(txt, 120), 'url', '/indispensables'));
  return true;
end $$;
revoke execute on function public.deliver_levelup_mission(uuid) from public, anon, authenticated;
grant execute on function public.deliver_levelup_mission(uuid) to service_role;

-- Passer une junior en Level Up Junior (Christina seule) : début aujourd'hui,
-- 3 séances mensuelles ajoutées après ses séances déjà faites.
create or replace function public.set_levelup_junior(rider uuid, parent_ok boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare base int;
begin
  if not public.is_head_coach() then raise exception 'Réservé à Christina'; end if;
  if not exists (select 1 from profiles where id = rider and role = 'rider'
                 and (parent_consent_at is not null or parent_ok)) then
    raise exception 'Coche l''accord du parent pour passer en Level Up Junior.';
  end if;
  update profiles set
    is_junior = true,
    program = 'levelup180',
    program_start = current_date,
    pause_days = 0, pause_until = null,
    parent_consent_at = coalesce(parent_consent_at, case when parent_ok then now() end)
  where id = rider;

  -- Séances libres de l'ancien programme (ni faites, ni réservées, ni datées) : retirées
  delete from sessions s
  where s.rider_id = rider and not s.done and s.booked_at is null and s.scheduled_at is null;
  select coalesce(max(number), 0) into base from sessions where rider_id = rider;
  insert into sessions (rider_id, number, theme)
  select rider, base + n, t from unnest(array['Mon lion', 'Le singe et mon souffle', 'Ma routine de championne']) with ordinality as x(t, n);
end $$;
revoke execute on function public.set_levelup_junior(uuid, boolean) from public, anon;
grant execute on function public.set_levelup_junior(uuid, boolean) to authenticated;
