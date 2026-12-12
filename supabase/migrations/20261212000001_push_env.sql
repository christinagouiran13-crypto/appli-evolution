-- =====================================================================
-- Notifications : ce que voit le téléphone de chaque cliente quand elle
-- ouvre son Profil ou touche « Activer » (iPhone ou Android, ouverte par
-- l'icône ou dans Safari, autorisation, erreur éventuelle).
-- Christina le voit dans la fiche de la cliente.
-- =====================================================================
create table if not exists public.push_env (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  state text,          -- on / off / denied / unsupported
  device text,         -- ex. « iPhone iOS 17.2 »
  standalone boolean,  -- ouverte par l'icône de l'écran d'accueil
  error text,          -- dernière erreur à l'activation
  updated_at timestamptz not null default now()
);
alter table public.push_env enable row level security;
create policy "push_env: soi-même" on public.push_env for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "push_env: coach lit" on public.push_env for select using (public.is_coach());
