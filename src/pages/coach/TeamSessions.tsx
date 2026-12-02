import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { useMe } from "../../lib/auth";
import { fmtDate } from "../../lib/dates";

type Row = {
  id: string; author_id: string; rider_id: string; created_at: string;
  sessions: { number: number | null; theme: string; scheduled_at: string | null } | null;
};

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// Séances faites par l'équipe, mois par mois, pour la rémunération.
// Une séance compte dès que la coach a envoyé son compte rendu.
export default function TeamSessions() {
  const { me, isHead, settings } = useMe();
  const rate = settings?.team_session_rate ?? 40;
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [rows, setRows] = useState<Row[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [progress, setProgress] = useState<Map<string, { done: number; total: number }>>(new Map());
  const [team, setTeam] = useState<{ id: string; first_name: string }[]>([]);

  useEffect(() => {
    (async () => {
      const { data: coaches } = await supabase.from("profiles").select("id, first_name").eq("role", "coach").eq("team_coach", true).order("first_name");
      const list = isHead ? (coaches ?? []) : (coaches ?? []).filter((c) => c.id === me.id);
      setTeam(list);
      if (list.length === 0) { setRows([]); return; }
      // Large fenêtre, puis tri par mois de la séance (ou du compte rendu)
      const from = new Date(ym.y, ym.m - 1, 1).toISOString();
      const to = new Date(ym.y, ym.m + 2, 1).toISOString();
      const { data } = await supabase.from("session_reports")
        .select("id, author_id, rider_id, created_at, sessions(number, theme, scheduled_at)")
        .in("author_id", list.map((c) => c.id)).gte("created_at", from).lt("created_at", to);
      const all = ((data ?? []) as unknown as Row[]).filter((r) => {
        const d = new Date(r.sessions?.scheduled_at ?? r.created_at);
        return d.getFullYear() === ym.y && d.getMonth() === ym.m;
      }).sort((a, b) => (a.sessions?.scheduled_at ?? a.created_at).localeCompare(b.sessions?.scheduled_at ?? b.created_at));
      setRows(all);
      const riders = [...new Set(all.map((r) => r.rider_id))];
      if (riders.length) {
        const [{ data: ps }, { data: ss }] = await Promise.all([
          supabase.from("profiles").select("id, first_name, last_name").in("id", riders),
          supabase.from("sessions").select("rider_id, done").in("rider_id", riders),
        ]);
        setNames(new Map((ps ?? []).map((p) => [p.id as string, `${p.first_name} ${p.last_name ?? ""}`.trim()])));
        const pr = new Map<string, { done: number; total: number }>();
        for (const s of ss ?? []) {
          const x = pr.get(s.rider_id as string) ?? { done: 0, total: 0 };
          x.total++; if (s.done) x.done++;
          pr.set(s.rider_id as string, x);
        }
        setProgress(pr);
      }
    })();
  }, [ym.y, ym.m, isHead, me.id]);

  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });

  return (
    <div className="stack-lg" style={{ maxWidth: 900 }}>
      <div className="stack-sm">
        <h1 className="h1">{isHead ? "Séances de l'équipe" : "Mes séances"}</h1>
        <div className="hint">Une séance compte dès que le compte rendu est envoyé (fiche de la cliente, onglet Séances). {rate} € par séance.</div>
      </div>
      <div className="row wrap">
        <button className="btn btn-light btn-sm" onClick={() => shift(-1)}>← Mois précédent</button>
        <b style={{ textTransform: "capitalize" }}>{MONTHS[ym.m]} {ym.y}</b>
        <button className="btn btn-light btn-sm" onClick={() => shift(1)}>Mois suivant →</button>
      </div>

      {team.length === 0 && <div className="empty">Pas encore de coach dans l'équipe.</div>}
      {team.map((c) => {
        const mine = rows.filter((r) => r.author_id === c.id);
        return (
          <section key={c.id} className="card card-lg stack">
            <div className="row-between wrap">
              <h2 className="h2">{c.first_name}</h2>
              <div className="bold">{mine.length} séance{mine.length > 1 ? "s" : ""} · {mine.length * rate} €</div>
            </div>
            {mine.length === 0 ? <div className="small muted">Aucune séance ce mois-ci.</div> : (
              <div className="table-box">
                <table className="list">
                  <thead><tr><th>Date</th><th>Cliente</th><th>Séance</th><th>Son parcours</th></tr></thead>
                  <tbody>
                    {mine.map((r) => {
                      const pr = progress.get(r.rider_id);
                      return (
                        <tr key={r.id}>
                          <td>{fmtDate(r.sessions?.scheduled_at ?? r.created_at)}</td>
                          <td><Link to={`/coach/cliente/${r.rider_id}?onglet=seances`}>{names.get(r.rider_id) ?? "—"}</Link></td>
                          <td>Séance {r.sessions?.number ?? ""} · {r.sessions?.theme ?? ""}</td>
                          <td className="muted">{pr ? `${pr.done} séance${pr.done > 1 ? "s" : ""} faite${pr.done > 1 ? "s" : ""} sur ${pr.total}${pr.done >= pr.total ? " ✅ parcours terminé" : ""}` : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
