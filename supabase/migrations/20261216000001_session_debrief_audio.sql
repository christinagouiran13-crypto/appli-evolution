-- =====================================================================
-- Débrief de séance de la coach : un vocal et les gros points à
-- reprendre à la séance suivante. Visible seulement par les coachs.
-- =====================================================================
alter table public.session_reports add column if not exists audio_path text;
alter table public.session_reports add column if not exists audio_seconds int;
alter table public.session_reports add column if not exists key_points text;

-- Fichiers audio privés des coachs (jamais visibles par les cavalières)
insert into storage.buckets (id, name, public, file_size_limit)
values ('coach-audio', 'coach-audio', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "coach-audio: lecture" on storage.objects;
create policy "coach-audio: lecture" on storage.objects for select using (bucket_id = 'coach-audio' and public.is_coach());
drop policy if exists "coach-audio: dépôt" on storage.objects;
create policy "coach-audio: dépôt" on storage.objects for insert with check (bucket_id = 'coach-audio' and public.is_coach());
drop policy if exists "coach-audio: mise à jour" on storage.objects;
create policy "coach-audio: mise à jour" on storage.objects for update using (bucket_id = 'coach-audio' and public.is_coach());
drop policy if exists "coach-audio: suppression" on storage.objects;
create policy "coach-audio: suppression" on storage.objects for delete using (bucket_id = 'coach-audio' and public.is_coach());
