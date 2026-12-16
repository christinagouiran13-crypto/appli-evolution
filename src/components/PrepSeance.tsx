import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { fmtDate, fmtDateTime, fmtShort } from "../lib/dates";
import { FEEDBACK_QUESTIONS, resultLabel } from "../lib/text";
import type { Checkin, Competition, Debrief, Feedback, Message, Profile, Session, SessionReport, WeeklyGoals } from "../lib/types";
import { SignedAudio } from "./Media";

// Fiche « Prépa séance » : tout ce qui s'est passé depuis la dernière séance, au même endroit.
// Lecture seule : rien n'est marqué comme lu, la cavalière ne voit rien.

type Data = {
  sessions: Session[]; reports: SessionReport[]; comps: Competition[]; debriefs: Debrief[];
  fbs: Feedback[]; checkins: Checkin[]; goals: WeeklyGoals[]; msgs: Message[];
};

const box: React.CSSProperties = { background: "var(--creme)", padding: 10, borderRadius: 10, whiteSpace: "pre-wrap" };
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export function PrepSeance({ p }: { p: Profile }) {
  const [d, setD] = useState<Data | null>(null);

  useEffect(() => {
    const id = p.id;
    Promise.all([
      supabase.from("sessions").select("*").eq("rider_id", id).order("number", { nullsFirst: false }).order("scheduled_at"),
      supabase.from("session_reports").select("*").eq("rider_id", id),
      supabase.from("competitions").select("*").eq("rider_id", id).order("date"),
      supabase.from("debriefs").select("*").eq("rider_id", id).order("date"),
      supabase.from("competition_feedback").select("*").eq("rider_id", id).order("date"),
      supabase.from("checkins").select("*").eq("rider_id", id).order("week_start"),
      supabase.from("weekly_goals").select("*").eq("rider_id", id).order("week_start"),
      supabase.from("messages").select("*").eq("sender_id", id).in("kind", ["victory", "urgent"]).order("created_at"),
    ]).then(([s, r, c, db, f, ck, g, m]) => setD({
      sessions: (s.data ?? []) as Session[], reports: (r.data ?? []) as SessionReport[],
      comps: (c.data ?? []) as Competition[], debriefs: (db.data ?? []) as Debrief[],
      fbs: (f.data ?? []) as Feedback[], checkins: (ck.data ?? []) as Checkin[],
      goals: (g.data ?? []) as WeeklyGoals[], msgs: (m.data ?? []) as Message[],
    }));
  }, [p.id]);

  if (!d) return <div className="loading">Chargement…</div>;

  const reports = new Map(d.reports.map((r) => [r.session_id, r]));
  const next = d.sessions.find((s) => !s.done);
  const last = [...d.sessions].reverse().find((s) => s.done);
  const lastReport = last ? reports.get(last.id) : undefined;
  // Point de départ : la dernière séance faite, sinon le début de l'accompagnement
  const sinceIso = last?.scheduled_at ?? lastReport?.created_at ?? p.program_start ?? p.activated_at ?? p.created_at;
  const since = (sinceIso ?? "2000-01-01").slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);

  const comps = d.comps.filter((c) => c.date >= since && c.date <= today);
  const upcoming = d.comps.filter((c) => c.date > today && (!next?.scheduled_at || c.date <= addDaysIso(next.scheduled_at.slice(0, 10), 21)));
  const debriefs = d.debriefs.filter((x) => x.date >= since);
  const fbs = d.fbs.filter((x) => x.date >= since);
  const checkins = d.checkins.filter((x) => x.created_at.slice(0, 10) >= since);
  const before = d.checkins.filter((x) => x.created_at.slice(0, 10) < since).slice(-4);
  const goals = d.goals.filter((x) => x.week_start >= addDaysIso(since, -6));
  const msgs = d.msgs.filter((x) => x.created_at.slice(0, 10) >= since);
  const nothing = !comps.length && !debriefs.length && !fbs.length && !checkins.length && !goals.length && !msgs.length;

  const usedDebriefs = new Set<string>();
  const usedFbs = new Set<string>();

  return (
    <div className="stack">
      <div className="card card-lg stack-sm" style={{ background: "#FFF6DD", borderColor: "#F2D27A" }}>
        <div className="h2">📋 Prépa {next ? `de la séance ${next.number ?? ""}${next.theme ? ` · ${next.theme}` : ""}` : "de la prochaine séance"}</div>
        <div className="small">
          {next?.scheduled_at ? <>Prévue {fmtDateTime(next.scheduled_at)}. </> : null}
          Tout ce qui s'est passé {last ? <>depuis la séance {last.number ?? ""}{last.scheduled_at ? ` du ${fmtDate(last.scheduled_at)}` : ""}</> : <>depuis le début de son accompagnement</>}.
        </div>
        <div className="tiny muted">Ouvrir cette fiche ne marque rien comme lu : {p.first_name} ne voit rien et tes alertes restent là.</div>
        {next?.prep && <div className="small" style={box}><b>Ce qu'elle doit préparer : </b>{next.prep}</div>}
      </div>

      {/* 1. Dernière séance */}
      {last && (
        <section className="card card-lg stack-sm">
          <div className="h3">🎙️ Ta dernière séance{last.number ? ` (séance ${last.number}${last.theme ? ` · ${last.theme}` : ""})` : ""}</div>
          {!lastReport && <div className="small muted">Pas de débrief noté pour cette séance.</div>}
          {lastReport?.audio_path && <SignedAudio bucket="coach-audio" path={lastReport.audio_path} />}
          {lastReport?.key_points && <div className="small" style={box}><b>📌 À reprendre : </b>{lastReport.key_points}</div>}
          {lastReport?.implemented && <div className="small"><b>Ce qu'elle a mis en place :</b> {lastReport.implemented}</div>}
          {lastReport?.liked && <div className="small"><b>Ce qu'elle a aimé :</b> {lastReport.liked}</div>}
          {lastReport?.attention_score && <div className="small"><b>Test d'attention :</b> {lastReport.attention_score}</div>}
        </section>
      )}

      {nothing && <div className="empty">Rien de nouveau de son côté depuis {last ? "la dernière séance" : "le début"} : ni concours, ni débrief, ni check-in.</div>}

      {/* 2. Concours (avec débrief et feedback rattachés) */}
      {(comps.length > 0 || upcoming.length > 0) && (
        <section className="stack-sm">
          <h2 className="h2">🏆 Ses concours</h2>
          {comps.map((c) => {
            const db = debriefs.find((x) => x.competition_id === c.id) ?? debriefs.find((x) => x.kind === "concours" && x.date === c.date && !x.competition_id);
            const fb = fbs.find((x) => x.competition_id === c.id) ?? fbs.find((x) => x.date >= c.date && x.date <= addDaysIso(c.date, 7) && !x.competition_id && !usedFbs.has(x.id));
            if (db) usedDebriefs.add(db.id);
            if (fb) usedFbs.add(fb.id);
            return (
              <div key={c.id} className="card card-lg stack-sm">
                <div className="row-between wrap">
                  <b>{fmtDate(c.date)} · {[c.event, c.location, c.height].filter(Boolean).join(" · ")}</b>
                  {db?.result && <span className="tag tag-rose">{resultLabel(db.result)}</span>}
                </div>
                {db ? <DebriefBlock d={db} /> : <div className="small muted">Pas de débrief.</div>}
                {fb ? <FeedbackBlock f={fb} p={p} /> : <div className="small muted">Pas de feedback.</div>}
              </div>
            );
          })}
          {upcoming.map((c) => (
            <div key={c.id} className="card stack-sm">
              <b>À venir · {fmtDate(c.date)} · {[c.event, c.location, c.height].filter(Boolean).join(" · ")}</b>
            </div>
          ))}
        </section>
      )}

      {/* 3. Débriefs et feedbacks sans concours rattaché */}
      {(debriefs.some((x) => !usedDebriefs.has(x.id)) || fbs.some((x) => !usedFbs.has(x.id))) && (
        <section className="stack-sm">
          <h2 className="h2">📝 Ses autres débriefs</h2>
          {debriefs.filter((x) => !usedDebriefs.has(x.id)).map((x) => (
            <div key={x.id} className="card card-lg stack-sm">
              <div className="row-between wrap">
                <b>{x.title || (x.kind === "cours" ? "Cours" : "Concours")} · {fmtShort(x.date)}</b>
                {x.kind === "concours" ? <span className="tag tag-rose">{resultLabel(x.result)}</span> : <span className="tag tag-gris">Après un cours</span>}
              </div>
              <DebriefBlock d={x} />
            </div>
          ))}
          {fbs.filter((x) => !usedFbs.has(x.id)).map((x) => (
            <div key={x.id} className="card card-lg stack-sm">
              <b>Feedback · {x.title || "Concours"} · {fmtShort(x.date)}</b>
              <FeedbackBlock f={x} p={p} open />
            </div>
          ))}
        </section>
      )}

      {/* 4. Check-ins */}
      {checkins.length > 0 && <CheckinsBlock list={checkins} before={before} />}

      {/* 5. Objectifs de la semaine */}
      {goals.length > 0 && (
        <section className="card card-lg stack-sm">
          <div className="h3">🎯 Ses objectifs de la semaine</div>
          {goals.map((w) => {
            const all = [...w.goals, ...w.process_goals];
            const done = all.filter((g) => g.done).length;
            return (
              <div key={w.id} className="stack-sm">
                <div className="small"><b>Semaine du {fmtShort(w.week_start)}</b>{all.length ? ` · ${done}/${all.length} atteints` : ""}</div>
                {all.map((g, i) => <div key={i} className="small">{g.done ? "✅" : "⬜️"} {g.text}</div>)}
                {w.takeaway && <div className="small" style={box}>Ce qu'elle retient : {w.takeaway}</div>}
              </div>
            );
          })}
        </section>
      )}

      {/* 6. Victoires et urgences */}
      {msgs.length > 0 && (
        <section className="card card-lg stack-sm">
          <div className="h3">💬 Ses victoires et urgences</div>
          {msgs.map((m) => (
            <div key={m.id} className="small" style={box}>
              <b>{m.kind === "victory" ? "🏆 Victoire" : "🚨 Urgence"} · {fmtShort(m.created_at)} : </b>{m.body ?? "(photo ou vidéo)"}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function addDaysIso(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function DebriefBlock({ d }: { d: Debrief }) {
  return (
    <div className="stack-sm">
      <div className="row wrap small">
        <span>Avant : <b>{d.mental_before ?? "—"}</b></span>
        <span>Pendant : <b>{d.mental_during ?? "—"}</b></span>
        <span>Après : <b>{d.mental_after ?? "—"}</b></span>
      </div>
      {d.went_well && <div className="small" style={box}><b>Ce qui a bien marché : </b>{d.went_well}</div>}
      {d.change_next && <div className="small" style={box}><b>Ce qu'elle change : </b>{d.change_next}</div>}
    </div>
  );
}

function FeedbackBlock({ f, p, open }: { f: Feedback; p: Pick<Profile, "gender">; open?: boolean }) {
  const answered = FEEDBACK_QUESTIONS.filter((q) => f.answers[q.key]);
  if (!answered.length) return null;
  return (
    <details open={open}>
      <summary className="small bold" style={{ cursor: "pointer" }}>Son feedback ({answered.length} réponse{answered.length > 1 ? "s" : ""})</summary>
      <div className="stack-sm" style={{ marginTop: 8 }}>
        {answered.map((q) => (
          <div key={q.key} className="small">
            <div className="muted">{p.gender === "m" ? q.m : q.f}</div>
            <div style={{ whiteSpace: "pre-wrap" }}>{f.answers[q.key]}</div>
          </div>
        ))}
      </div>
    </details>
  );
}

function CheckinsBlock({ list, before }: { list: Checkin[]; before: Checkin[] }) {
  const rows: [string, keyof Checkin, boolean][] = [
    ["Confiance", "confidence", true], ["Stress", "stress", false], ["Concentration", "focus", true], ["Motivation", "motivation", true],
  ];
  return (
    <section className="card card-lg stack-sm">
      <div className="h3">📊 Ses check-ins ({list.length})</div>
      <div className="row wrap small">
        {rows.map(([label, key, upIsGood]) => {
          const now = avg(list.map((c) => c[key] as number));
          const prev = avg(before.map((c) => c[key] as number));
          const diff = now !== null && prev !== null ? Math.round((now - prev) * 10) / 10 : null;
          const arrow = diff === null || diff === 0 ? "" : diff > 0 ? " ↗" : " ↘";
          const good = diff === null || diff === 0 ? null : (diff > 0) === upIsGood;
          return (
            <span key={key}>
              {label} <b>{now}</b>
              {arrow && <b style={{ color: good ? "var(--vert, #2F5D50)" : "#C0675A" }}>{arrow} {diff! > 0 ? "+" : ""}{diff}</b>}
            </span>
          );
        })}
      </div>
      {before.length > 0 && <div className="tiny muted">Moyennes depuis la dernière séance ; les flèches comparent aux semaines d'avant.</div>}
      {list.filter((c) => c.mind).map((c) => (
        <div key={c.id} className="small" style={box}><b>Semaine du {fmtShort(c.week_start)} : </b>« {c.mind} »</div>
      ))}
    </section>
  );
}
