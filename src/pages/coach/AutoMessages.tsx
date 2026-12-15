import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { QuickRepliesAdmin } from "../../components/QuickRepliesAdmin";

type Tpl = { code: string; label: string; body: string; enabled: boolean; sort: number; variants?: string[] | null };

// Messages qui peuvent avoir plusieurs versions, envoyées à tour de rôle
const ROTATING = new Set([
  "tuesday_a", "tuesday_b", "eve_competition", "after_competition", "no_checkin_7d", "eve_session",
  "hour_session", "end_starter", "session_reminder", "junior_midway", "junior_midway_booked",
]);

const WHEN: Record<string, string> = {
  welcome: "Dans sa conversation privée, dès qu'elle active son compte.",
  tuesday_a: "Le mardi à 9 h, une semaine sur deux (en alternance avec B). Pas envoyé si le check-in de la semaine est déjà fait ou s’il y a eu un échange dans les 48 h.",
  tuesday_b: "Le mardi à 9 h, une semaine sur deux (en alternance avec A). Pas envoyé si le check-in de la semaine est déjà fait ou s’il y a eu un échange dans les 48 h.",
  eve_competition: "La veille d'un concours noté dans son calendrier, à 18 h.",
  after_competition: "Le lendemain d'un concours à 10 h, si le débrief n'est pas fait.",
  no_checkin_7d: "Après 7 jours sans check-in, à 10 h (une seule fois).",
  eve_session: "La veille d'une séance, à 18 h.",
  end_starter: "Une semaine avant la fin de Starter 90, à 10 h.",
  junior_midway: "Juniors : 7 jours après chaque séance, à 10 h, si la séance suivante n'est pas encore réservée.",
  junior_midway_booked: "Juniors : 7 jours après chaque séance, à 10 h, si la séance suivante est déjà réservée ({date}, {heure}).",
  session_reminder: "Tous les 15 jours à 10 h, seulement si aucune séance n'est prévue (sauf juniors).",
  junior_mission: "Juniors : tous les 15 jours à 10 h, avec la mission suivante de ta liste (page Indispensables).",
};

export default function AutoMessages() {
  const [list, setList] = useState<Tpl[]>([]);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    supabase.from("auto_messages").select("*").order("sort").then(({ data }) => setList((data as Tpl[]) ?? []));
  }, []);
  async function save(t: Tpl) {
    const patch: Partial<Tpl> = { body: t.body, enabled: t.enabled };
    if (ROTATING.has(t.code)) patch.variants = (t.variants ?? []).map((v) => v.trim()).filter(Boolean);
    const { error } = await supabase.from("auto_messages").update(patch).eq("code", t.code);
    setSaved(error ? "Erreur, réessaie." : `« ${t.label} » enregistré.`);
    setTimeout(() => setSaved(null), 2500);
  }
  const set = (code: string, patch: Partial<Tpl>) => setList(list.map((x) => (x.code === code ? { ...x, ...patch } : x)));
  return (
    <div className="stack-lg" style={{ maxWidth: 820 }}>
      <div className="stack-sm">
        <h1 className="h1">Messages automatiques</h1>
        <p className="muted" style={{ margin: 0 }}>
          Écris-les une fois avec tes mots : l'appli les envoie à ta place, dans la conversation privée de chaque cliente, avec une notification.
          Tu peux utiliser <b>{"{prenom}"}</b> (son prénom), <b>{"{cavaliere}"}</b> (cavalière ou cavalier), pour la veille de séance <b>{"{heure}"}</b> et <b>{"{lien}"}</b>, et pour les juniors <b>{"{mission}"}</b>.
        </p>
      </div>
      {saved && <div className="success">{saved}</div>}
      {list.map((t) => (
        <div key={t.code} className="card card-lg stack-sm">
          <div className="row-between wrap">
            <b>{t.label}</b>
            <label className="check" style={{ padding: 0 }}><input type="checkbox" checked={t.enabled} onChange={(e) => set(t.code, { enabled: e.target.checked })} /><span>Activé</span></label>
          </div>
          <div className="hint">{WHEN[t.code]}</div>
          <textarea className="textarea" rows={3} aria-label={t.label} value={t.body} onChange={(e) => set(t.code, { body: e.target.value })} />
          {ROTATING.has(t.code) && (
            <>
              {(t.variants ?? []).map((v, i) => (
                <div key={i} className="stack-sm">
                  <div className="row-between">
                    <span className="hint">Version {i + 2}</span>
                    <button className="btn btn-sm btn-ghost" onClick={() => set(t.code, { variants: (t.variants ?? []).filter((_, j) => j !== i) })}>Supprimer</button>
                  </div>
                  <textarea className="textarea" rows={3} aria-label={`${t.label}, version ${i + 2}`} value={v}
                    onChange={(e) => set(t.code, { variants: (t.variants ?? []).map((x, j) => (j === i ? e.target.value : x)) })} />
                </div>
              ))}
              <div className="hint">
                {(t.variants ?? []).length
                  ? `${(t.variants ?? []).length + 1} versions : chaque cliente reçoit la suivante à chaque fois, pour ne pas lire toujours le même message.`
                  : "Ajoute d'autres versions pour que tes clientes ne lisent pas toujours le même message."}
              </div>
              <button className="btn btn-sm btn-ghost" style={{ alignSelf: "flex-start" }} onClick={() => set(t.code, { variants: [...(t.variants ?? []), ""] })}>+ Ajouter une version</button>
            </>
          )}
          <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => save(t)}>Enregistrer</button>
        </div>
      ))}
      <QuickRepliesAdmin />
    </div>
  );
}
