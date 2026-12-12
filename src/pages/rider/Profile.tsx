import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { compressImage, upload } from "../../lib/storage";
import { currentPushState, disablePush, enablePush, iosTooOld, isIOS, isStandalone, reportPushEnv, testPush } from "../../lib/push";
import { g, programLabel } from "../../lib/text";
import { fmtDate } from "../../lib/dates";
import type { Profile as P } from "../../lib/types";
import { BackHeader } from "../../components/BackHeader";
import { Avatar } from "../../components/Avatar";
import { Icon } from "../../components/Icon";

const DISCIPLINES = ["CSO", "CCE", "Dressage", "Autre"];

export default function Profile() {
  const { profile, refresh, signOut } = useAuth();
  const me = profile!;
  const [f, setF] = useState({
    first_name: me.first_name, discipline: me.discipline ?? "", level: me.level ?? "",
    horse_name: me.horse_name ?? "",
  });
  const [prefs, setPrefs] = useState(me.notif_prefs);
  const [saved, setSaved] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [push, setPush] = useState<string>("unknown");
  const [deletion, setDeletion] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushErr, setPushErr] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    currentPushState().then((st) => { setPush(st); reportPushEnv(me.id, st); });
    supabase.from("deletion_requests").select("id").eq("rider_id", me.id).then(({ data }) => setDeletion((data ?? []).length > 0));
  }, [me.id]);

  async function save(patch: Partial<P>) {
    setErr(null);
    const { error } = await supabase.from("profiles").update(patch).eq("id", me.id);
    if (error) { setErr("Pas enregistré. Réessaie."); return; }
    setSaved("Enregistré");
    setTimeout(() => setSaved(null), 2000);
    refresh();
  }

  async function changePhoto(file: File) {
    const blob = await compressImage(file, 600);
    const path = `${me.id}/photo-${Date.now()}.jpg`;
    await upload("avatars", path, blob, "image/jpeg");
    await save({ avatar_path: path });
  }

  async function sendTest() {
    setPushMsg("Envoi en cours…");
    try {
      let r = await testPush();
      if (r.sent === 0) {
        // Abonnement muet : on le refait à neuf, puis on réessaie
        await enablePush(); setPush("on");
        r = await testPush();
      }
      setPushMsg(r.sent > 0
        ? "C'est parti ! Tu dois recevoir une notification dans quelques secondes. Si rien n'arrive, regarde les réglages ci-dessous."
        : "La notification n'a pas pu partir. Touche « Désactiver », puis « Activer » à nouveau.");
    } catch (e) { setPushMsg((e as Error).message); }
  }

  async function togglePush() {
    setPushErr(null); setPushMsg(null); setPushBusy(true);
    try {
      if (push === "on") { await disablePush(); setPush("off"); reportPushEnv(me.id, "off"); }
      else {
        await enablePush(); setPush("on"); reportPushEnv(me.id, "on");
        setPushMsg("✅ C'est activé ! Touche « M'envoyer une notification de test » pour vérifier.");
      }
    } catch (e) {
      const m = (e as Error).message || "Erreur inconnue";
      setPushErr(m);
      const st = await currentPushState().catch(() => "off");
      setPush(st);
      reportPushEnv(me.id, st, m);
    } finally { setPushBusy(false); }
  }

  async function requestDeletion() {
    if (!confirm("Tu demandes la suppression définitive de ton compte et de toutes tes données (check-ins, débriefs, messages, photos). Christina s'en occupe sous un mois maximum. Continuer ?")) return;
    const { error } = await supabase.from("deletion_requests").insert({});
    if (!error) setDeletion(true);
  }

  const isRider = me.role === "rider" || me.team_coach;
  const [cal, setCal] = useState(me.calendly_url ?? "");

  return (
    <div className="page">
      <BackHeader />
      <div className="row" style={{ gap: 16 }}>
        <button className="btn-ghost" style={{ border: "none", background: "none", padding: 0, cursor: "pointer" }} onClick={() => fileRef.current?.click()} aria-label="Changer ma photo">
          <Avatar path={me.avatar_path} name={me.first_name} size={72} />
        </button>
        <div className="grow">
          <h1 className="h1" style={{ fontSize: 26 }}>{me.first_name} {me.last_name}</h1>
          {isRider && me.program && <div className="muted small">{programLabel(me)}{me.program_start ? ` depuis le ${fmtDate(me.program_start, { day: "numeric", month: "long", year: "numeric" })}` : ""}</div>}
          <button className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => fileRef.current?.click()}>Changer ma photo</button>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) changePhoto(file); e.target.value = ""; }} />
      </div>

      {me.role === "coach" && me.team_coach && (
        <section className="card stack-sm">
          <h2 className="h2">Mon agenda Calendly</h2>
          <div className="small">Les cavalières que tu suis réservent leurs séances sur ce lien. Elles reçoivent automatiquement la confirmation avec le lien de la visio, un rappel la veille et 1 heure avant.</div>
          <input className="input" aria-label="Mon lien Calendly" placeholder="https://calendly.com/ton-nom/seance" value={cal}
            onChange={(e) => setCal(e.target.value)} onBlur={() => {
              const v = cal.trim();
              if (v && !/^https:\/\/calendly\.com\/\S+$/.test(v)) { setErr("Le lien doit commencer par https://calendly.com/"); return; }
              save({ calendly_url: v || null });
            }} />
        </section>
      )}

      <section className="stack">
        <div className="field"><label htmlFor="fn">Prénom</label>
          <input id="fn" className="input" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} onBlur={() => f.first_name.trim() && save({ first_name: f.first_name.trim() })} /></div>
        {isRider && (
          <>
            <div className="field"><span className="label">Discipline</span>
              <div className="pills" role="group" aria-label="Discipline">
                {DISCIPLINES.map((d) => (
                  <button key={d} className="pill" aria-pressed={f.discipline === d} onClick={() => { setF({ ...f, discipline: d }); save({ discipline: d }); }}>{d}</button>
                ))}
              </div></div>
            <div className="field"><label htmlFor="lv">Niveau</label>
              <input id="lv" className="input" placeholder="Ex. : Amateur 2, Club 1…" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} onBlur={() => save({ level: f.level })} /></div>
            <div className="field"><label htmlFor="hn">Nom de mon cheval</label>
              <input id="hn" className="input" value={f.horse_name} onChange={(e) => setF({ ...f, horse_name: e.target.value })} onBlur={() => save({ horse_name: f.horse_name })} /></div>
            <Link to="/objectifs" className="card card-link"><div className="grow"><div className="h3">Mes objectifs</div><div className="small muted">Finalité, puis séance et processus chaque semaine</div></div><Icon name="chevron" size={18} /></Link>
          </>
        )}
        {saved && <div className="success">{saved}</div>}
        {err && <div className="error">{err}</div>}
      </section>

      <section className="card stack">
        <h2 className="h2">Notifications</h2>
        {push === "unsupported" ? (
          iosTooOld() ? (
            <div className="error">Ton iPhone n'est pas à jour : les notifications demandent au moins iOS 16.4. Va dans Réglages → Général → Mise à jour logicielle, puis reviens ici.</div>
          ) : isIOS() && !isStandalone() ? (
            <div className="stack-sm">
              <div className="error">🔕 Tu es dans <b>Safari</b>, pas dans l'appli : sur iPhone, les notifications ne marchent que depuis l'icône Évolution.</div>
              <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
                <li>Touche le bouton <b>Partager</b> (carré avec une flèche vers le haut ; s'il n'est pas visible, touche d'abord « … » en bas à droite).</li>
                <li>Touche <b>« Sur l'écran d'accueil »</b>. Si tu vois « Ouvrir comme app web », laisse-le <b>activé</b>.</li>
                <li>Touche <b>« Ajouter »</b>, ferme Safari, puis ouvre l'appli par la nouvelle <b>icône Évolution</b> et reviens ici.</li>
              </ol>
              <div className="hint">Tu as déjà l'icône mais elle t'amène ici ? Supprime-la (appui long → Supprimer l'app) et refais ces 3 étapes.</div>
            </div>
          ) : (
            <div className="small muted">Ce navigateur ne permet pas les notifications. Ouvre l'appli avec Chrome (Android) ou par l'icône Évolution (iPhone).</div>
          )
        ) : push === "denied" ? (
          <div className="stack-sm">
            <div className="error">🔕 Les notifications sont bloquées sur ce téléphone.</div>
            <div className="small">{isIOS()
              ? "Va dans les Réglages de l'iPhone → Notifications → Évolution, et active « Autoriser les notifications »."
              : "Touche le cadenas ou les 3 petits points en haut de l'écran → Paramètres du site → Notifications → Autoriser. Ou : Réglages du téléphone → Applications → Évolution → Notifications."}</div>
          </div>
        ) : push === "on" ? (
          <>
            <div className="success">✅ Activées sur ce téléphone</div>
            <div className="row wrap">
              <button className="btn btn-sm" onClick={sendTest}><Icon name="bell" size={18} />M'envoyer une notification de test</button>
              <button className="btn btn-sm btn-light" onClick={togglePush}>Désactiver</button>
            </div>
            {pushMsg && <div className="small">{pushMsg}</div>}
            <div className="hint">
              Rien ne s'affiche ? Vérifie dans les <b>Réglages</b> du téléphone, rubrique <b>Notifications</b>, puis <b>Évolution</b>, que « Autoriser les notifications » est activé.
              {isIOS() ? " Vérifie aussi que le mode Concentration (lune) ne bloque pas Évolution." : ""}
            </div>
          </>
        ) : (
          <>
            <div className="error">🔕 Pas encore activées sur ce téléphone : tu ne reçois rien pour l'instant.</div>
            <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={togglePush} disabled={pushBusy}>
              <Icon name="bell" size={18} />{pushBusy ? "Activation…" : "Activer sur ce téléphone"}
            </button>
            {isIOS() && <div className="hint">Une fenêtre va s'ouvrir : touche <b>« Autoriser »</b>.</div>}
          </>
        )}
        {pushErr && <div className="error">{pushErr}</div>}
        {pushMsg && push !== "on" && <div className="small">{pushMsg}</div>}
        {push === "on" && ([
          ["messages", "Nouveaux messages"],
          ...(isRider ? [["checkin", "Rappel de check-in"], ["competition", "Veille et lendemain de concours"], ["session", "Rappel de séance"]] : []),
          ...(me.role === "coach" && !me.team_coach ? [["activity", "Quand mes clientes remplissent quelque chose (check-in, objectifs, routine, débrief, feedback, concours)"]] : []),
        ] as [keyof P["notif_prefs"], string][]).map(([k, label]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={prefs[k] !== false} onChange={(e) => { const p = { ...prefs, [k]: e.target.checked }; setPrefs(p); save({ notif_prefs: p }); }} />
            <span>{label}</span>
          </label>
        ))}
      </section>

      <section className="stack">
        <Link to="/confidentialite" className="card card-link"><div className="grow">Confidentialité et données personnelles</div><Icon name="chevron" size={18} /></Link>
        <button className="btn btn-light btn-block" onClick={signOut}><Icon name="logout" size={18} />Me déconnecter</button>
        {isRider && (deletion ? (
          <div className="success">Ta demande de suppression est enregistrée. Christina s'en occupe et te prévient.</div>
        ) : (
          <button className="btn btn-ghost" style={{ color: "var(--danger)" }} onClick={requestDeletion}>Supprimer mon compte et mes données</button>
        ))}
        {isRider && me.is_junior && <div className="hint">Compte junior créé avec l'accord de {me.parent_name ?? g(me, "ton parent", "ton parent")}.</div>}
      </section>
    </div>
  );
}
