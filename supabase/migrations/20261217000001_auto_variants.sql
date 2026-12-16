-- Plusieurs versions des messages automatiques, envoyées à tour de rôle à chaque cliente.
update public.auto_messages set sort = sort * 10 where sort < 1000;

update public.auto_messages set label = 'Chaque mardi (version A)' where code = 'tuesday_a';
update public.auto_messages set label = 'Chaque mardi (version B)' where code = 'tuesday_b';
update public.auto_messages set label = 'Veille d''un concours (version A)' where code = 'eve_competition';
update public.auto_messages set label = 'Lendemain d''un concours (version A)' where code = 'after_competition';
update public.auto_messages set label = '7 jours sans nouvelles (version A)' where code = 'no_checkin_7d';

insert into public.auto_messages (code, label, body, sort)
select v.code, v.label, v.body, coalesce((select sort from public.auto_messages where code = v.after), 0) + 1
from (values
  ('tuesday_c', 'Chaque mardi (version C)', 'tuesday_b',
   'Coucou {prenom}, comment tu vas ? Raconte-moi un peu ta semaine avec ton cheval. Ton check-in t''attend, 2 minutes et c''est fait !'),
  ('eve_competition_b', 'Veille d''un concours (version B)', 'eve_competition',
   'Coucou {prenom}, comment tu te sens pour ton concours demain ? Je suis avec toi, n''hésite pas si tu as besoin.'),
  ('after_competition_b', 'Lendemain d''un concours (version B)', 'after_competition',
   'Coucou {prenom}, comment ça s''est passé hier ? J''attends ton retour ! Pense à faire ton débrief et ton feedback.'),
  ('no_checkin_7d_b', '7 jours sans nouvelles (version B)', 'no_checkin_7d',
   'Coucou {prenom}, ça fait quelques jours que je n''ai pas eu de tes nouvelles. Comment ça va, toi et ton cheval ? Ton check-in t''attend.')
) as v(code, label, after, body)
on conflict (code) do nothing;
