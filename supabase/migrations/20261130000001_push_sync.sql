-- =====================================================================
-- Notifications : réenregistrement automatique de l'abonnement de
-- l'appareil à chaque ouverture, et vue coach « qui reçoit les notifs ».
-- =====================================================================
alter table public.push_subscriptions add column if not exists last_seen_at timestamptz not null default now();

-- Enregistre l'abonnement de cet appareil pour la personne connectée
-- (si le téléphone était lié à un autre compte, il passe à celui-ci).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  delete from push_subscriptions where endpoint = p_endpoint and user_id <> auth.uid();
  insert into push_subscriptions (endpoint, user_id, p256dh, auth, last_seen_at)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, now())
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, last_seen_at = now();
end $$;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- Pour la coach : nombre d'appareils qui reçoivent les notifications, par cliente
create or replace function public.push_devices()
returns table (user_id uuid, devices int, last_seen timestamptz)
language sql stable security definer set search_path = public as $$
  select s.user_id, count(*)::int, max(s.last_seen_at)
  from push_subscriptions s
  where public.is_coach()
  group by s.user_id
$$;
grant execute on function public.push_devices() to authenticated;
