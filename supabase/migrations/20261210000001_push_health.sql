-- =====================================================================
-- Notifications : on garde le résultat de chaque envoi par appareil
-- (dernier envoi réussi, dernière erreur), pour que Christina voie
-- tout de suite si le téléphone d'une cliente accepte les notifications.
-- =====================================================================
alter table public.push_subscriptions add column if not exists last_ok_at timestamptz;
alter table public.push_subscriptions add column if not exists last_error text;
alter table public.push_subscriptions add column if not exists last_error_at timestamptz;
alter table public.push_subscriptions add column if not exists fails int not null default 0;

drop function if exists public.push_devices();
create function public.push_devices()
returns table (user_id uuid, devices int, last_seen timestamptz, last_ok timestamptz, last_error text, last_error_at timestamptz, failing int)
language sql stable security definer set search_path = public as $$
  select s.user_id, count(*)::int, max(s.last_seen_at), max(s.last_ok_at),
         (array_agg(s.last_error order by s.last_error_at desc nulls last))[1],
         max(s.last_error_at),
         count(*) filter (where s.fails > 0 and (s.last_ok_at is null or s.last_ok_at < s.last_error_at))::int
  from push_subscriptions s
  where public.is_coach()
  group by s.user_id
$$;
grant execute on function public.push_devices() to authenticated;

-- Abonnements abandonnés par Apple / Google (réponse 404 ou 410).
-- Si le téléphone essaie de réenregistrer le même, on lui dit d'en créer un neuf
-- (avant, il le réenregistrait tel quel et restait muet pour toujours).
create table if not exists private.dead_push_endpoints (
  endpoint text primary key,
  dead_at timestamptz not null default now()
);

create or replace function public.mark_push_dead(p_endpoint text) returns void
language sql security definer set search_path = public, private as $$
  insert into private.dead_push_endpoints (endpoint) values (p_endpoint) on conflict do nothing;
  delete from public.push_subscriptions where endpoint = p_endpoint;
$$;
revoke execute on function public.mark_push_dead(text) from public, anon, authenticated;
grant execute on function public.mark_push_dead(text) to service_role;

-- Renvoie false si cet abonnement est mort : l'appli doit en créer un neuf.
drop function if exists public.save_push_subscription(text, text, text);
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = public, private as $$
begin
  if auth.uid() is null then raise exception 'Connexion requise'; end if;
  if exists (select 1 from private.dead_push_endpoints where endpoint = p_endpoint) then return false; end if;
  delete from push_subscriptions where endpoint = p_endpoint and user_id <> auth.uid();
  insert into push_subscriptions (endpoint, user_id, p256dh, auth, last_seen_at)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, now())
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, last_seen_at = now();
  return true;
end $$;
revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
