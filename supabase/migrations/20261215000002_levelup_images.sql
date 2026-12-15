-- =====================================================================
-- Level Up Junior : les images des missions créées par Christina.
-- Elles partent avec le message de la mission et s'affichent dans
-- « Mes missions ». (Images de l'appli : /missions/levelup-N.jpg)
-- =====================================================================
alter table public.junior_missions add column if not exists image_url text;

update public.junior_missions set image_url = '/missions/levelup-' || (position + 1) || '.jpg'
where program = 'levelup180' and image_url is null and position between 0 and 5;

-- La mission part avec son image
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
  insert into messages (thread_rider_id, sender_id, kind, body, image_path) values (rider, public.coach_id(), 'auto', txt, m.image_url);
  insert into junior_mission_sent (rider_id, mission_id) values (rider, m.id) on conflict do nothing;
  perform private.call_function('push', jsonb_build_object(
    'type', 'notify', 'user_id', rider, 'pref', 'session',
    'title', 'Christina', 'body', left(txt, 120), 'url', '/indispensables'));
  return true;
end $$;
revoke execute on function public.deliver_levelup_mission(uuid) from public, anon, authenticated;
grant execute on function public.deliver_levelup_mission(uuid) to service_role;
