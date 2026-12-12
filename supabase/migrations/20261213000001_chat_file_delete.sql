-- Quand un message avec photo / vidéo / vocal est supprimé, le fichier
-- est effacé aussi : par la personne qui l'a envoyé, ou par Christina.
drop policy if exists "chat: suppression" on storage.objects;
create policy "chat: suppression" on storage.objects for delete using (
  bucket_id = 'chat' and (owner = auth.uid() or public.is_head_coach())
);
