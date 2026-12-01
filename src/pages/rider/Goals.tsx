import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { useAuth, useMe } from "../../lib/auth";
import { addDays, currentWeek, fmtShort } from "../../lib/dates";
import type { GoalItem, WeeklyGoals } from "../../lib/types";
import { BackHeader } from "../../components/BackHeader";
import { Icon } from "../../components/Icon";

function GoalList({ items, onChange, placeholder, readOnly }: {
  items: GoalItem[]; onChange: (v: GoalItem[]) => void; placeholder: string; readOnly?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!draft.trim()) return;
    onChange([...items, { text: draft.trim(), done: false }]);
    setDraft("");
  };
  return (
    <div className="stack-sm">
      {items.map((it, i) => (
        <div key={i} className="card row" style={{ padding: "8px 12px" }}>
          <label className="check grow" style={{ alignItems: "center" }}>
            <input type="checkbox" checked={it.done} disabled={readOnly}
              onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} />
            <span style={{ textDecoration: it.done ? "line-through" : undefined, color: it.done ? "var(--texte-doux)" : undefined }}>{it.text}</span>
          </label>
          {!readOnly && (
            <button className="icon-btn" style={{ border: "none" }} aria-label={`Retirer « ${it.text} »`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      ))}
      {!readOnly && (
        <div className="row">
          <input className="input grow" placeholder={placeholder} value={draft} onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} aria-label={placeholder} />
          <button className="icon-btn solid" aria-label="Ajouter" onClick={add}><Icon name="plus" size={18} /></button>
        </div>
      )}
    </div>
  );
}

export default function Goals() {
  const { me } = useMe();
  const { refresh } = useAuth();
  const [finale, setFinale] = useState(me.season_goal ?? "");
  const [ultime, setUltime] = useState(me.ultimate_goal ?? "");
  const [process, setProcess] = useState<GoalItem[]>(me.process_goals ?? []);
  const [week, setWeek] = useState(currentWeek());
  const [g, setG] = useState<Pick<WeeklyGoals, "goals" | "process_goals" | "takeaway">>({ goals: [], process_goals: [], takeaway: "" });
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [loaded, setLoaded] = useState(false);
  const readOnly = me.status !== "active";
  const isCurrent = week === currentWeek();

  useEffect(() => {
    setLoaded(false);
    supabase.from("weekly_goals").select("*").eq("rider_id", me.id).eq("week_start", week).maybeSingle().then(({ data }) => {
      setG(data ? { goals: data.goals, process_goals: data.process_goals, takeaway: data.takeaway ?? "" } : { goals: [], process_goals: [], takeaway: "" });
      setLoaded(true);
    });
  }, [me.id, week]);

  async function save(next: typeof g) {
    setG(next);
    if (readOnly) return;
    setSaved("saving");
    const { error } = await supabase.from("weekly_goals").upsert(
      { rider_id: me.id, week_start: week, ...next, updated_at: new Date().toISOString() },
      { onConflict: "rider_id,week_start" },
    );
    setSaved(error ? "error" : "saved");
  }

  async function saveProfile(patch: { season_goal?: string | null; ultimate_goal?: string | null; process_goals?: GoalItem[] }) {
    if (readOnly) return;
    setSaved("saving");
    const { error } = await supabase.from("profiles").update(patch).eq("id", me.id);
    setSaved(error ? "error" : "saved");
    if (!error) refresh();
  }

  return (
    <div className="page">
      <BackHeader label={isCurrent ? "Cette semaine" : `Semaine du ${fmtShort(week)}`} />
      <div className="stack-sm">
        <h1 className="h1">Mes objectifs</h1>
        <p className="muted" style={{ margin: 0 }}>Les 4 niveaux d'objectifs du module 1, pour clarifier ton chemin vers le succès.</p>
      </div>

      <section className="card-rose stack">
        <div className="stack-sm">
          <h2 className="h2">🎯 Mon objectif de finalité</h2>
          <div className="small">Ce que tu veux atteindre à l'issue de ton accompagnement.</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Que souhaites-tu accomplir spécifiquement avec cet accompagnement ?</li>
            <li>En terminant ces séances, quels changements espères-tu voir dans ta vie de cavalière et dans ta performance ?</li>
          </ul>
        </div>
        <textarea className="textarea" rows={2} disabled={readOnly} aria-label="Mon objectif de finalité"
          placeholder="Ex. : courir mon premier Amateur 2 sereine et concentrée du début à la fin"
          value={finale} onChange={(e) => setFinale(e.target.value)}
          onBlur={() => finale.trim() !== (me.season_goal ?? "") && saveProfile({ season_goal: finale.trim() || null })} />
      </section>

      <div className="stack-sm">
        <h2 className="h2">📅 Mes objectifs de séance</h2>
      </div>
      <div className="row-between">
        <button className="btn btn-light btn-sm" onClick={() => setWeek(addDays(week, -7))}>← Semaine précédente</button>
        {!isCurrent && <button className="btn btn-light btn-sm" onClick={() => setWeek(addDays(week, 7))}>Suivante →</button>}
      </div>
      {loaded && (
        <>
          <section className="stack">
            <div className="stack-sm">
              <div className="hint">Tes objectifs de séance pour tes entraînements de la semaine. Par rapport à ton objectif final, qu'est-ce que tu veux avancer ? Qu'est-ce qui te ferait dire, à la fin, que tu as progressé ?</div>
            </div>
            <GoalList items={g.goals} readOnly={readOnly} placeholder="Ex. : enchaîner le parcours sans m'arrêter"
              onChange={(goals) => save({ ...g, goals })} />
          </section>
          {g.process_goals.length > 0 && <section className="stack">
            <div className="stack-sm">
              <h3 className="h3">Processus notés cette semaine</h3>
            </div>
            <GoalList items={g.process_goals} readOnly={readOnly} placeholder="Ex. : 3 respirations avant d'entrer en piste"
              onChange={(process_goals) => save({ ...g, process_goals })} />
          </section>}
          <section className="field">
            <label htmlFor="take">En fin de semaine : ce que je retiens</label>
            <textarea id="take" className="textarea" disabled={readOnly} value={g.takeaway ?? ""}
              placeholder="Coche ce qui est atteint, puis note ce que tu retiens."
              onChange={(e) => setG({ ...g, takeaway: e.target.value })} onBlur={() => save(g)} />
          </section>
        </>
      )}

      <section className="stack">
        <div className="stack-sm">
          <h2 className="h2">🧭 Mes objectifs de processus</h2>
          <div className="hint">Les actions concrètes à mettre en place pour avancer vers ton objectif de finalité. Quelles actions précises dois-tu mettre en place pour progresser ? Elles restent d'une semaine à l'autre : coche quand c'est acquis.</div>
        </div>
        <GoalList items={process} readOnly={readOnly} placeholder="Ex. : 3 respirations avant d'entrer en piste"
          onChange={(v) => { setProcess(v); saveProfile({ process_goals: v }); }} />
      </section>

      <section className="card-soft stack">
        <div className="stack-sm">
          <h2 className="h2">🌟 Mon objectif ultime</h2>
          <div className="small">Ton rêve de cavalière, à long terme, au-delà de l'accompagnement.</div>
        </div>
        <textarea className="textarea" rows={2} disabled={readOnly} aria-label="Mon objectif ultime"
          placeholder="Ex. : courir un Grand Prix avec mon cheval"
          value={ultime} onChange={(e) => setUltime(e.target.value)}
          onBlur={() => ultime.trim() !== (me.ultimate_goal ?? "") && saveProfile({ ultimate_goal: ultime.trim() || null })} />
      </section>
      <div className="hint" aria-live="polite">
        {saved === "saving" && "Enregistrement…"}
        {saved === "saved" && "Enregistré. Christina voit tous tes objectifs."}
        {saved === "error" && "Pas enregistré : vérifie ta connexion."}
      </div>
    </div>
  );
}
