import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { newId, upload } from "../lib/storage";
import { useRecorder } from "../lib/useRecorder";
import { SignedAudio } from "./Media";
import { AudioPlayer } from "./AudioPlayer";
import { useMe } from "../lib/auth";
import { fmtDate } from "../lib/dates";
import type { Session, SessionReport } from "../lib/types";

type Kind = "concentration" | "plan" | "bilan" | "autre";
export function reportKind(theme: string): Kind {
  const t = theme.toLowerCase();
  if (t.includes("concentration")) return "concentration";
  if (t.includes("plan d")) return "plan";
  if (t.includes("bilan")) return "bilan";
  return "autre";
}

const STOP = ["Oui", "Pas encore décidé", "Non"];

// Compte rendu d'une séance : rempli par la coach qui a fait la séance, lu par Christina
export function SessionReportBox({ s, report, authorName, onSaved }: {
  s: Session; report: SessionReport | null; authorName?: string; onSaved: () => void;
}) {
  const { me, isHead } = useMe();
  const kind = reportKind(s.theme ?? "");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    attention_score: report?.attention_score ?? "", liked: report?.liked ?? "", implemented: report?.implemented ?? "",
    stop_answer: report?.stop_answer ?? "", action_plan: report?.action_plan ?? "", notes: report?.notes ?? "",
    key_points: report?.key_points ?? "",
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rec = useRecorder();
  // Vocal enregistré mais pas encore envoyé
  const [vocal, setVocal] = useState<{ blob: Blob; seconds: number; url: string } | null>(null);
  const [dropAudio, setDropAudio] = useState(false);
  useEffect(() => () => { if (vocal) URL.revokeObjectURL(vocal.url); }, [vocal]);

  async function toggleRec() {
    setErr(null);
    if (!rec.recording) {
      try { await rec.start(); } catch { setErr("Autorise le micro pour enregistrer ton débrief."); }
      return;
    }
    const r = await rec.stop();
    if (!r || r.seconds < 1) return;
    if (r.silent) { setErr("🔇 Ton vocal semble sans son : le micro n'a rien capté. Réessaie (ferme et rouvre l'appli si ça continue)."); return; }
    setVocal({ blob: r.blob, seconds: r.seconds, url: URL.createObjectURL(r.blob) });
    setDropAudio(false);
  }

  async function save() {
    setErr(null);
    setBusy(true);
    const clean: Record<string, unknown> = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
    try {
      if (vocal) {
        const ext = vocal.blob.type.includes("webm") ? "webm" : "m4a";
        clean.audio_path = await upload("coach-audio", `${s.rider_id}/${newId()}.${ext}`, vocal.blob, vocal.blob.type);
        clean.audio_seconds = vocal.seconds;
      } else if (dropAudio) { clean.audio_path = null; clean.audio_seconds = null; }
    } catch { setBusy(false); setErr("Le vocal n'a pas pu être envoyé. Réessaie."); return; }
    if ((vocal || dropAudio) && report?.audio_path) await supabase.storage.from("coach-audio").remove([report.audio_path]).catch(() => undefined);
    setBusy(false);
    const { error } = report
      ? await supabase.from("session_reports").update({ ...clean, updated_at: new Date().toISOString() }).eq("id", report.id)
      : await supabase.from("session_reports").insert({ ...clean, session_id: s.id, rider_id: s.rider_id, author_id: me.id });
    if (error) { setErr("Pas enregistré : " + error.message); return; }
    // Le compte rendu vaut « séance faite »
    if (!s.done) await supabase.from("sessions").update({ done: true }).eq("id", s.id);
    setVocal(null); setDropAudio(false);
    setOpen(false);
    onSaved();
  }

  async function markRead() {
    if (report && isHead && !report.read_at && report.author_id !== me.id) {
      await supabase.from("session_reports").update({ read_at: new Date().toISOString() }).eq("id", report.id);
      onSaved();
    }
  }

  if (!open) {
    if (!report) {
      return <button className="btn btn-sm btn-light" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>{isHead ? "🎙️ Débrief de séance (vocal + points clés)" : "📝 Écrire le compte rendu"}</button>;
    }
    const unread = isHead && !report.read_at && report.author_id !== me.id;
    return (
      <div className="stack-sm" style={{ background: "var(--creme)", borderRadius: 12, padding: 12 }} onClick={markRead}>
        <div className="row-between">
          <b className="small">📝 Compte rendu{authorName ? ` de ${authorName}` : ""} · {fmtDate(report.created_at)}</b>
          {unread && <span className="tag tag-rose">Nouveau</span>}
        </div>
        {report.audio_path && <div onClick={(e) => e.stopPropagation()}><SignedAudio bucket="coach-audio" path={report.audio_path} /></div>}
        {report.key_points && <div className="small" style={{ whiteSpace: "pre-wrap" }}><b>📌 À reprendre la prochaine fois :</b>{"\n"}{report.key_points}</div>}
        {report.attention_score && <div className="small"><b>Score au test d'attention :</b> {report.attention_score}</div>}
        {report.liked && <div className="small"><b>Ce qu'elle a aimé :</b> {report.liked}</div>}
        {report.implemented && <div className="small"><b>Ce qu'elle a mis en place :</b> {report.implemented}</div>}
        {report.stop_answer && <div className="small"><b>Va-t-elle utiliser le STOP ?</b> {report.stop_answer}</div>}
        {report.action_plan && <div className="small" style={{ whiteSpace: "pre-wrap" }}><b>Plan d'action :</b>{"\n"}{report.action_plan}</div>}
        {report.notes && <div className="small" style={{ whiteSpace: "pre-wrap" }}><b>Remarques :</b> {report.notes}</div>}
        <div className="row wrap">
          {unread && <button className="btn btn-sm" onClick={markRead}>Marquer comme lu</button>}
          <button className="btn btn-sm btn-ghost" onClick={() => setOpen(true)}>Modifier</button>
        </div>
      </div>
    );
  }

  const field = (k: keyof typeof f, label: string, rows = 2, ph = "") => (
    <div className="field">
      <label className="small bold" htmlFor={`${k}-${s.id}`}>{label}</label>
      <textarea id={`${k}-${s.id}`} className="textarea" rows={rows} placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );

  return (
    <div className="stack-sm" style={{ background: "var(--creme)", borderRadius: 12, padding: 12 }}>
      <b className="small">📝 Compte rendu de la séance {s.number ?? ""}</b>
      <div className="field">
        <span className="small bold">🎙️ Débrief vocal (à réécouter avant la prochaine séance)</span>
        {rec.recording ? (
          <div className="row" style={{ gap: 8 }}>
            <span className="bold small">Enregistrement… {rec.seconds} s</span>
            <span className="vu" aria-hidden="true"><span style={{ width: `${Math.min(100, Math.round(rec.level * 300))}%` }} /></span>
            <button type="button" className="btn btn-sm" onClick={toggleRec}>Arrêter</button>
          </div>
        ) : vocal ? (
          <div className="stack-sm">
            <AudioPlayer src={vocal.url} />
            <div className="row wrap">
              <button type="button" className="btn btn-sm btn-light" onClick={toggleRec}>🎙️ Recommencer</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setVocal(null)}>Supprimer ce vocal</button>
            </div>
          </div>
        ) : report?.audio_path && !dropAudio ? (
          <div className="stack-sm">
            <SignedAudio bucket="coach-audio" path={report.audio_path} />
            <div className="row wrap">
              <button type="button" className="btn btn-sm btn-light" onClick={toggleRec}>🎙️ Remplacer le vocal</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDropAudio(true)}>Supprimer le vocal</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={toggleRec}>🎙️ Enregistrer mon débrief</button>
        )}
      </div>
      {field("key_points", "📌 Les gros points à reprendre à la prochaine séance", 3, "Ex. : retravailler la respiration au paddock, vérifier si elle a utilisé le STOP…")}
      {kind === "concentration" && (
        <>
          <div className="field">
            <label className="small bold" htmlFor={`att-${s.id}`}>Score au test d'attention</label>
            <input id={`att-${s.id}`} className="input" placeholder="Ex. : 32" value={f.attention_score} onChange={(e) => setF({ ...f, attention_score: e.target.value })} />
          </div>
          {field("liked", "Ce qu'elle a aimé")}
          {field("implemented", "Ce qu'elle a mis en place")}
          <div className="field">
            <span className="small bold">Va-t-elle utiliser le STOP ?</span>
            <div className="pills">{STOP.map((o) => (
              <button key={o} type="button" className="pill" aria-pressed={f.stop_answer === o} onClick={() => setF({ ...f, stop_answer: o })}>{o}</button>
            ))}</div>
          </div>
        </>
      )}
      {kind === "plan" && field("action_plan", "Le plan d'action mis en place avec elle", 6, "Étape par étape…")}
      {kind === "plan" && <div className="hint">👉 Avant de raccrocher, réserve son bilan avec Christina avec elle : bouton « Réserver son bilan » en haut de cet onglet, une fois ce compte rendu envoyé.</div>}
      {kind === "autre" && (
        <>
          {field("liked", "Ce qu'elle a aimé")}
          {field("implemented", "Ce qu'elle a mis en place")}
        </>
      )}
      {field("notes", kind === "bilan" ? "Ce qui ressort du bilan" : "Remarques (facultatif)", 3)}
      {err && <div className="error">{err}</div>}
      <div className="row">
        <button className="btn btn-sm" disabled={busy || rec.recording} onClick={save}>{report ? "Enregistrer" : isHead ? "Enregistrer" : "Envoyer à Christina"}</button>
        <button className="btn btn-sm btn-ghost" onClick={() => setOpen(false)}>Annuler</button>
      </div>
    </div>
  );
}
