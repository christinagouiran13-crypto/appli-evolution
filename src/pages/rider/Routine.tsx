import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useMe } from "../../lib/auth";
import type { Phase, Routine as R, RoutineAudio } from "../../lib/types";
import { SignedAudio } from "../../components/Media";
import { Celebration } from "../../components/Celebration";
import { Icon } from "../../components/Icon";
import { BackHeader } from "../../components/BackHeader";
import { newId } from "../../lib/storage";

export const PHASES: { key: Phase; label: string; title: string; hint: string; ph: string }[] = [
  { key: "quotidien", label: "Au quotidien", title: "Au quotidien",
    hint: "Ce que tu fais chaque jour et à chaque séance à cheval : tes 3 points positifs, tes affirmations, ta respiration, ton journaling…",
    ph: "Ex. : noter mes 3 points positifs après chaque séance" },
  { key: "avant", label: "Avant", title: "Avant le concours",
    hint: "Du réveil jusqu'à l'entrée en piste : sur la route, le matin, à la reconnaissance, en préparant ton cheval, à la détente.",
    ph: "Ex. : 3 respirations au paddock" },
  { key: "pendant", label: "Pendant", title: "Pendant le parcours",
    hint: "Dans ton parcours : pour te lancer, en sortie de courbe, en cas de stress.",
    ph: "Ex. : regarder loin en sortie de courbe" },
  { key: "apres", label: "Après", title: "Après le concours",
    hint: "Après ton parcours : pour récupérer, retenir le positif et débriefer.",
    ph: "Ex. : noter 3 choses réussies" },
];
const CONCOURS: Phase[] = ["avant", "pendant", "apres"];

export default function Routine() {
  const { me, refresh } = useMe();
  const [r, setR] = useState<R | null>(null);
  const [audios, setAudios] = useState<RoutineAudio[]>([]);
  const [phase, setPhase] = useState<Phase>("avant");
  const [celebrate, setCelebrate] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const readOnly = me.status !== "active";

  useEffect(() => {
    refresh(); // mot d'ancrage à jour
    supabase.from("routines").select("*").eq("rider_id", me.id).maybeSingle().then(({ data }) => setR(data as R));
    supabase.from("routine_audios").select("*").eq("rider_id", me.id).order("created_at").then(({ data }) => setAudios((data as RoutineAudio[]) ?? []));
  }, [me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!r) return <div className="loading">Chargement…</div>;
  // La célébration ne compte que la routine de concours
  const all = CONCOURS.flatMap((k) => r.steps[k] ?? []);
  const info = PHASES.find((p) => p.key === phase)!;
  const daily = phase === "quotidien";
  const steps = r.steps[phase] ?? [];

  async function toggle(id: string) {
    if (readOnly || !r) return;
    const checked = r.checked.includes(id) ? r.checked.filter((x) => x !== id) : [...r.checked, id];
    setR({ ...r, checked });
    await supabase.from("routines").update({ checked }).eq("rider_id", me.id);
    if (all.length > 0 && all.every((s) => checked.includes(s.id)) && !r.checked.includes(id)) setCelebrate(true);
  }

  async function reset() {
    if (!r) return;
    setR({ ...r, checked: [] });
    await supabase.from("routines").update({ checked: [] }).eq("rider_id", me.id);
  }

  const done = steps.filter((s) => r.checked.includes(s.id)).length;

  async function saveSteps(next: R["steps"]) {
    if (!r) return;
    setR({ ...r, steps: next });
    await supabase.from("routines").update({ steps: next }).eq("rider_id", me.id);
  }
  const addStep = () => {
    if (!draft.trim() || !r) return;
    saveSteps({ ...r.steps, [phase]: [...steps, { id: newId(), text: draft.trim() }] });
    setDraft("");
  };
  const delStep = (id: string) => r && saveSteps({ ...r.steps, [phase]: steps.filter((x) => x.id !== id) });
  const editStep = (id: string, text: string) => r && setR({ ...r, steps: { ...r.steps, [phase]: steps.map((x) => (x.id === id ? { ...x, text } : x)) } });
  const moveStep = (i: number, d: number) => {
    if (!r) return;
    const a = [...steps]; const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    saveSteps({ ...r.steps, [phase]: a });
  };

  return (
    <div className="page">
      <BackHeader to="/indispensables" label="Mes indispensables" />
      <div className="stack-sm">
        <h1 className="h1">Ma routine</h1>
        <p className="muted" style={{ margin: 0 }}>Ta routine du quotidien, et ta routine de concours à cocher le jour J. Construis-les avec Christina.</p>
      </div>
      {!readOnly && (
        <button className={`btn btn-sm ${editing ? "" : "btn-light"}`} style={{ alignSelf: "flex-start" }} onClick={() => setEditing(!editing)}>
          <Icon name={editing ? "check" : "edit"} size={16} />{editing ? "J'ai fini de modifier" : "Modifier ma routine"}
        </button>
      )}

      {me.anchor_word && (
        <div className="card-soft stack-sm center">
          <div className="eyebrow">Mon mot d'ancrage</div>
          <div className="serif" style={{ fontSize: 30, fontWeight: 500 }}>{me.anchor_word}</div>
        </div>
      )}

      <div className="segmented" role="group" aria-label="Type de routine">
        <button aria-pressed={daily} onClick={() => setPhase("quotidien")}>🌱 Au quotidien</button>
        <button aria-pressed={!daily} onClick={() => daily && setPhase("avant")}>🏆 En concours</button>
      </div>
      {!daily && (
        <div className="segmented" role="group" aria-label="Moment du concours">
          {PHASES.filter((p) => p.key !== "quotidien").map((p) => (
            <button key={p.key} aria-pressed={phase === p.key} onClick={() => setPhase(p.key)}>{p.label}</button>
          ))}
        </div>
      )}
      <div className="hint">{info.hint}</div>

      {editing ? (
        <div className="stack-sm">
          {steps.map((s, i) => (
            <StepEdit key={s.id} label={`Étape ${i + 1}`} value={s.text} onChange={(v) => editStep(s.id, v)} onBlur={() => r && saveSteps(r.steps)}
              onUp={() => moveStep(i, -1)} onDelete={() => delStep(s.id)}
              move={<MoveTo current={phase} onMove={(to) => r && saveSteps(moveToPhase(r.steps, phase, s.id, to))} />} />
          ))}
          <div className="row">
            <input className="input grow" aria-label="Nouvelle étape" placeholder={info.ph} value={draft}
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addStep())} />
            <button className="icon-btn solid" aria-label="Ajouter l'étape" onClick={addStep}><Icon name="plus" size={18} /></button>
          </div>
        </div>
      ) : steps.length === 0 ? (
        <div className="empty">Pas encore d'étape ici. Touche « Modifier ma routine » pour la construire, ou prépare-la avec Christina en séance.</div>
      ) : (
        daily ? (
        <div className="stack-sm">
          {steps.map((s) => <div key={s.id} className="card">{s.text}</div>)}
        </div>
        ) : (
        <div className="stack-sm">
          <div className="small muted">{done} sur {steps.length} étapes</div>
          {steps.map((s) => (
            <label key={s.id} className="card check" style={{ alignItems: "center" }}>
              <input type="checkbox" checked={r.checked.includes(s.id)} disabled={readOnly} onChange={() => toggle(s.id)} />
              <span style={{ textDecoration: r.checked.includes(s.id) ? "line-through" : undefined }}>{s.text}</span>
            </label>
          ))}
        </div>
        )
      )}

      {!readOnly && !editing && !daily && r.checked.length > 0 && (
        <button className="btn btn-light btn-sm" style={{ alignSelf: "flex-start" }} onClick={reset}>Tout décocher pour le prochain concours</button>
      )}

      {audios.length > 0 && (
        <section className="stack">
          <h2 className="h2">Mes audios de visualisation</h2>
          {audios.map((a) => (
            <div key={a.id} className="card stack-sm">
              <div className="h3">{a.title}</div>
              <SignedAudio bucket="audios" path={a.path} />
            </div>
          ))}
        </section>
      )}

      {celebrate && (
        <Celebration title="Routine au paddock !" onClose={() => setCelebrate(false)}>
          <p style={{ margin: 0 }}>Tu as suivi ta routine en entier. C'est exactement ça, la préparation mentale.</p>
        </Celebration>
      )}
    </div>
  );
}

// Déplacer une étape vers un autre moment (ex. : du « Avant » vers « Au quotidien »)
export function moveToPhase(steps: R["steps"], from: Phase, id: string, to: Phase): R["steps"] {
  const step = (steps[from] ?? []).find((x) => x.id === id);
  if (!step || from === to) return steps;
  return { ...steps, [from]: (steps[from] ?? []).filter((x) => x.id !== id), [to]: [...(steps[to] ?? []), step] };
}

// Une étape de routine en modification : le texte en entier (sur plusieurs lignes
// si besoin), et les boutons en dessous.
export function StepEdit({ value, label, onChange, onBlur, onUp, move, onDelete }: {
  value: string; label: string; onChange: (v: string) => void; onBlur?: () => void;
  onUp: () => void; move: React.ReactNode; onDelete: () => void;
}) {
  const grow = (el: HTMLTextAreaElement | null) => { if (el) { el.style.height = "auto"; el.style.height = `${el.scrollHeight + 2}px`; } };
  return (
    <div className="step-edit">
      <textarea className="textarea" rows={1} aria-label={label} value={value} placeholder="Étape"
        ref={grow} onInput={(e) => grow(e.currentTarget)} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
        <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label="Monter l'étape" onClick={onUp}>↑</button>
        {move}
        <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label="Supprimer l'étape" onClick={onDelete}><Icon name="close" size={13} /></button>
      </div>
    </div>
  );
}

export function MoveTo({ current, onMove }: { current: Phase; onMove: (to: Phase) => void }) {
  return (
    <select className="input" style={{ width: 44, padding: "0 4px", height: 32 }} aria-label="Déplacer vers…" value=""
      onChange={(e) => e.target.value && onMove(e.target.value as Phase)}>
      <option value="">⇄</option>
      {PHASES.filter((p) => p.key !== current).map((p) => <option key={p.key} value={p.key}>Déplacer vers : {p.title}</option>)}
    </select>
  );
}
