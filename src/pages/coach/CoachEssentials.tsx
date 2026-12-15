import { useCallback, useEffect, useState } from "react";
import { FEEDBACK_QUESTIONS } from "../../lib/text";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import type { JuniorMission } from "../../lib/types";
import { ResourceManager } from "../../components/Resources";
import { TrainingAdmin } from "../../components/TrainingAdmin";
import { OffersAdmin } from "../../components/OffersAdmin";
import { Icon } from "../../components/Icon";
import { newId, signedUrl, upload } from "../../lib/storage";

// Les indispensables communs à toutes les clientes + missions junior
export default function CoachEssentials() {
  const { settings, refresh } = useAuth();
  const [rescue, setRescue] = useState(settings?.rescue_text ?? "");
  const [msg, setMsg] = useState<string | null>(null);

  async function saveRescue() {
    const { error } = await supabase.from("app_settings").update({ rescue_text: rescue }).eq("id", true);
    setMsg(error ? "Pas enregistré, réessaie." : "Boîte de secours enregistrée.");
    setTimeout(() => setMsg(null), 2500);
    refresh();
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 820 }}>
      <div className="stack-sm">
        <h1 className="h1">Indispensables</h1>
        <p className="muted" style={{ margin: 0 }}>
          Ce que tu mets ici est visible par <b>toutes</b> tes clientes, dans leur onglet « Indispensables ».
          Pour ajouter quelque chose à une seule cliente, ouvre sa fiche, onglet « Indispensables ».
        </p>
      </div>

      <section className="card card-lg stack">
        <h2 className="h2">Boîte de secours (commune)</h2>
        <div className="hint">S'affiche quand une cavalière ouvre sa boîte de secours, et juste après qu'elle a appuyé sur « Urgence ».</div>
        <textarea className="textarea" rows={7} aria-label="Boîte de secours commune" value={rescue} onChange={(e) => setRescue(e.target.value)} />
        {msg && <div className="success">{msg}</div>}
        <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={saveRescue}>Enregistrer</button>
      </section>

      <section className="stack">
        <h2 className="h2">Audios, fichiers et liens (pour toutes)</h2>
        <ResourceManager riderId={null} />
      </section>

      <section className="card card-lg stack">
        <div className="row-between wrap"><h2 className="h2">Questionnaire de feedback après concours</h2><span className="tag tag-vert">✓ Déjà en ligne</span></div>
        <div className="hint">Intégré à l'appli : tes clientes le remplissent depuis Indispensables, après un débrief ou depuis Concours. Tu reçois une carte « Feedback à lire ». Rien à ajouter.</div>
        <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
          {FEEDBACK_QUESTIONS.map((q) => <li key={q.key}>{q.f}</li>)}
        </ol>
      </section>

      <TrainingAdmin />

      <OffersAdmin />

      <Missions />
    </div>
  );
}

function Missions() {
  const [program, setProgram] = useState<JuniorMission["program"]>("starter90");
  const [list, setList] = useState<JuniorMission[]>([]);
  const [f, setF] = useState({ title: "", body: "" });
  const load = useCallback(() => {
    supabase.from("junior_missions").select("*").eq("program", program).order("position").order("created_at").then(({ data }) => setList((data as JuniorMission[]) ?? []));
  }, [program]);
  useEffect(load, [load]);

  async function add() {
    if (!f.title.trim()) return;
    await supabase.from("junior_missions").insert({ title: f.title.trim(), body: f.body.trim(), position: list.length, program });
    setF({ title: "", body: "" });
    load();
  }
  async function save(m: JuniorMission) {
    await supabase.from("junior_missions").update({ title: m.title, body: m.body, after_message: m.after_message }).eq("id", m.id);
    load();
  }
  async function attachPdf(m: JuniorMission, file: File) {
    const path = `commun/missions/${newId()}.pdf`;
    await upload("resources", path, file, "application/pdf");
    if (m.pdf_path) await supabase.storage.from("resources").remove([m.pdf_path]);
    await supabase.from("junior_missions").update({ pdf_path: path }).eq("id", m.id);
    load();
  }
  async function del(m: JuniorMission) {
    if (!confirm(`Supprimer la mission « ${m.title} » ?`)) return;
    await supabase.from("junior_missions").delete().eq("id", m.id);
    load();
  }
  async function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const a = [...list];
    [a[i], a[j]] = [a[j], a[i]];
    await Promise.all(a.map((m, k) => supabase.from("junior_missions").update({ position: k }).eq("id", m.id)));
    load();
  }

  return (
    <section className="stack">
      <div className="stack-sm">
        <div className="row-between wrap"><h2 className="h2">Missions junior</h2><span className="tag tag-vert">✓ Déjà en ligne</span></div>
        <div className="pills" role="group" aria-label="Programme">
          <button className="pill" aria-pressed={program === "starter90"} onClick={() => setProgram("starter90")}>Junior 90</button>
          <button className="pill" aria-pressed={program === "levelup180"} onClick={() => setProgram("levelup180")}>Level Up Junior</button>
        </div>
        <div className="hint">{program === "starter90"
          ? "Environ 1 heure après la séance N (ou quand tu coches « Séance faite »), la junior reçoit ton message de fin de séance N, et la mission N. Elle la retrouve ensuite dans Indispensables, rubrique « Mes missions », sous forme de fiche mise en page (qu'elle peut enregistrer en PDF). Tu n'as rien à déposer : la fiche (bouton « Voir la fiche ») remplace le PDF."
          : "Une mission tous les 15 jours, à 10 h : la 1re le jour où tu passes la junior en Level Up Junior (onglet Gestion de sa fiche), puis 15 jours après, etc. Elle la retrouve aussi dans Indispensables, rubrique « Mes missions »."}</div>
      </div>
      {list.length === 0 && <div className="empty">Aucune mission pour l'instant.</div>}
      {list.map((m, i) => <MissionRow key={m.id} m={m} n={i + 1} when={program === "levelup180" ? (i === 0 ? "le jour du début" : `au jour ${i * 15}`) : `après la séance ${i + 1}`} onSave={save} onDelete={del} onUp={() => move(i, -1)} onPdf={(f) => attachPdf(m, f)} />)}
      <div className="card card-lg stack">
        <div className="h3">Nouvelle mission</div>
        <input className="input" aria-label="Titre de la mission" placeholder="Titre (ex. : Ma bulle de concentration)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <textarea className="textarea" aria-label="Consigne" placeholder="La consigne de la mission" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={add}><Icon name="plus" size={16} />Ajouter la mission</button>
      </div>
    </section>
  );
}

function MissionRow({ m, n, when, onSave, onDelete, onUp, onPdf }: { m: JuniorMission; n: number; when: string; onSave: (m: JuniorMission) => void; onDelete: (m: JuniorMission) => void; onUp: () => void; onPdf: (f: File) => void }) {
  const [f, setF] = useState(m);
  useEffect(() => setF(m), [m]);
  return (
    <div className="card stack-sm">
      <div className="row-between"><b>Mission {n}</b>
        <div className="row" style={{ gap: 4 }}>
          <button className="icon-btn" style={{ width: 36, height: 36 }} aria-label="Monter" onClick={onUp}>↑</button>
          <button className="btn btn-ghost btn-sm" onClick={() => onDelete(m)}>Supprimer</button>
        </div></div>
      {m.image_url && <img src={m.image_url} alt={m.title} style={{ width: 120, borderRadius: 10 }} />}
      <label className="small muted" htmlFor={`am-${m.id}`}>Message qui accompagne la mission, envoyé {when} ({"{prenom}"} = son prénom)</label>
      <textarea id={`am-${m.id}`} className="textarea" rows={2} value={f.after_message} onChange={(e) => setF({ ...f, after_message: e.target.value })} />
      <label className="small muted" htmlFor={`mt-${m.id}`}>Mission</label>
      <input id={`mt-${m.id}`} className="input" aria-label="Titre" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <textarea className="textarea" aria-label="Consigne" rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
      <div className="row wrap">
        <a className="btn btn-sm" href={`/coach/mission/${m.id}`} target="_blank" rel="noreferrer">Voir la fiche (comme ta junior)</a>
        {m.pdf_path && <button className="btn btn-sm btn-light" onClick={async () => { const u = await signedUrl("resources", m.pdf_path!); if (u) window.open(u, "_blank"); }}>Voir ton PDF</button>}
        <label className="btn btn-sm btn-light" style={{ cursor: "pointer" }}>
          <Icon name="plus" size={16} />{m.pdf_path ? "Remplacer ton PDF" : "Joindre un autre PDF (facultatif, inutile)"}
          <input type="file" accept="application/pdf" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) onPdf(file); e.target.value = ""; }} />
        </label>
      </div>
      <button className="btn btn-sm btn-light" style={{ alignSelf: "flex-start" }} onClick={() => onSave(f)}>Enregistrer</button>
    </div>
  );
}
