-- Messages automatiques : plusieurs versions par message, envoyées à tour de rôle
-- pour que les cavalières ne reçoivent pas toujours le même texte.

alter table public.auto_messages add column if not exists variants text[] not null default '{}';

-- Version envoyée (0 = texte principal, 1 = 1re version en plus…) et message concerné,
-- pour passer à la version suivante la fois d'après.
alter table public.auto_message_log add column if not exists template text;
alter table public.auto_message_log add column if not exists variant smallint;
create index if not exists auto_message_log_rotation on public.auto_message_log (rider_id, template, sent_at desc);

-- Premières versions en plus (modifiables dans « Messages automatiques »)
update public.auto_messages set variants = array[
  'Coucou {prenom} ! Comment s''est passé ton concours ? Raconte-moi tout dans ton débrief et ton questionnaire de feedback, tant que c''est encore frais.',
  'Hello {prenom} ! Avant que la semaine reprenne le dessus, prends 5 minutes pour ton débrief et ton feedback : ce que tu as ressenti hier, c''est de l''or pour la suite.',
  'Bravo pour ce concours, {prenom} ! Quel que soit le résultat, on apprend de chacun : ton débrief et ton questionnaire de feedback t''attendent.'
] where code = 'after_competition' and variants = '{}';

update public.auto_messages set variants = array[
  'C''est demain, {prenom} ! Ce soir, relis ta routine « avant », respire, et souviens-toi de tout le travail que tu as fait. Je crois en toi.',
  'Veille de concours {prenom} : pas besoin d''en faire plus, tout le travail est fait. Relis ta routine « avant » et va te coucher tôt. Je pense à toi demain !'
] where code = 'eve_competition' and variants = '{}';

update public.auto_messages set variants = array[
  'Hello {prenom} ! Ça fait quelques jours que je n''ai pas de tes nouvelles. Comment ça se passe à cheval ? 2 minutes de check-in et je suis à jour.',
  'Coucou {prenom}, petite pensée pour toi ! Où en es-tu cette semaine ? Ton check-in m''aide à t''accompagner au plus juste.'
] where code = 'no_checkin_7d' and variants = '{}';

update public.auto_messages set variants = array[
  'Hello {prenom} ! On n''a pas encore de séance de prévue ensemble : tu peux réserver la prochaine dans l''onglet Accueil, rubrique « Mes séances ».',
  'Coucou {prenom}, et si on se calait une séance ? Les créneaux sont dans l''onglet Accueil, rubrique « Mes séances ».'
] where code = 'session_reminder' and variants = '{}';
