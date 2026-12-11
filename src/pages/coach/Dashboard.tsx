import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { currentWeek, fmtShort, programProgress, relativeDay, todayISO } from "../../lib/dates";
import { useMe } from "../../lib/auth";
import { ALERT_LABEL, programLabel } from "../../lib/text";
import type { Alert } from "../../lib/types";
import { useCoachData, type ClientRow } from "./useCoachData";
import { Avatar } from "../../components/Avatar";
import { FinishButton } from "./ClientDetail";

const ACTION: Record<string, { label: string; tab: string }> = {
  urgent: { label: "Lui répondre maintenant", tab: "messages" },
  new_signup: { label: "Vérifier sa fiche", tab: "gestion" },
  feedback_unread: { label: "Lire le feedback", tab: "debriefs" },
  interest: { label: "Lui répondre", tab: "messages" },
  confidence_drop: { label: "Lui écrire", tab: "messages" },
  stress_high: { label: "Lui écrire", tab: "messages" },
  dropout: { label: "La relancer", tab: "messages" },
  debrief_unread: { label: "Voir le débrief", tab: "debriefs" },
  message_waiting: { label: "Répondre", tab: "messages" },
  appointment: { label: "Noter la séance", tab: "seances" },
  program_end: { label: "Caler le bilan", tab: "seances" },
  deletion: { label: "Traiter la demande", tab: "gestion" },
};

type Filter = "all" | "todo" | "weekend" | "alumni" | "archived";

export default function Dashboard() {
  const { me, settings, isHead } = useMe();
  const [reports, setReports] = useState<{ id: string; rider_id: string; author: string; session: string; created_at: string }[]>([]);
  useEffect(() => {
    if (!isHead) return;
    (async () => {
      const { data } = await supabase.from("session_reports").select("id, rider_id, author_id, created_at, sessions(number, theme)")
        .is("read_at", null).neq("author_id", me.id).order("created_at", { ascending: false });
      const rs = (data ?? []) as unknown as { id: string; rider_id: string; author_id: string; created_at: string; sessions: { number: number | null; theme: string } | null }[];
      const ids = [...new Set(rs.map((x) => x.author_id))];
      const { data: ps } = ids.length ? await supabase.from("profiles").select("id, first_name").in("id", ids) : { data: [] };
      const names = new Map((ps ?? []).map((x) => [x.id as string, x.first_name as string]));
      setReports(rs.map((x) => ({ id: x.id, rider_id: x.rider_id, author: names.get(x.author_id) ?? "", created_at: x.created_at,
        session: `Séance ${x.sessions?.number ?? ""} · ${x.sessions?.theme ?? ""}` })));
    })();
  }, [isHead, me.id]);
  const nav = useNavigate();
  const { rows, alerts, loading, reload, kpis, weekend } = useCoachData();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Panel | null>(null);
  const toggle = (k: Panel) => setOpen((o) => (o === k ? null : k));
  const [devices, setDevices] = useState<Set<string> | null>(null);
  useEffect(() => {
    supabase.rpc("push_devices").then(({ data }) => setDevices(new Set(((data ?? []) as { user_id: string; devices: number; failing: number }[])
      .filter((d) => d.failing < d.devices).map((d) => d.user_id))));
  }, []);

  async function dismiss(a: Alert) {
    await supabase.from("alert_dismissals").insert({ rider_id: a.rider_id, kind: a.kind, ref_key: a.ref_key });
    if (a.kind === "debrief_unread") await supabase.from("debriefs").update({ coach_read_at: new Date().toISOString() }).eq("id", a.ref_key);
    if (a.kind === "feedback_unread") await supabase.from("competition_feedback").update({ coach_read_at: new Date().toISOString() }).eq("id", a.ref_key);
    if (a.kind === "appointment") await supabase.from("appointment_requests").update({ status: "done" }).eq("id", a.ref_key);
    reload();
  }

  const byId = new Map(rows.map((r) => [r.id, r]));
  const shown = rows.filter((r) => {
    if (filter === "archived") return r.status === "archived";
    if (filter === "alumni") return r.status === "alumni";
    if (r.status !== "active") return false;
    if (filter === "todo") return r.alerts.length > 0;
    if (filter === "weekend") return !!r.nextComp && r.nextComp.date >= weekend.from && r.nextComp.date <= weekend.to;
    return true;
  });

  if (loading) return <div className="loading">Chargement…</div>;

  return (
    <>
      <div className="stack-sm">
        <div className="eyebrow">Bonjour {me.first_name}</div>
        <h1 className="h1" style={{ fontSize: 36 }}>Qui a besoin de toi cette semaine</h1>
      </div>

      <div className="kpis">
        <Kpi label="Clientes actives" value={kpis.active} note="Tous programmes confondus" open={open === "active"} onClick={() => toggle("active")} />
        <Kpi label="Check-ins reçus" value={`${kpis.checkins} / ${kpis.active}`} note="Cette semaine" open={open === "checkins"} onClick={() => toggle("checkins")} />
        <Kpi label="Concours ce week-end" value={kpis.weekend} note={`Du ${fmtShort(weekend.from)} au ${fmtShort(weekend.to)}`} open={open === "weekend"} onClick={() => toggle("weekend")} />
        <Kpi label="À traiter" value={kpis.todo} note={kpis.todo ? "Détail ci-dessous" : "Tout va bien"}
          onClick={() => document.getElementById("a-traiter")?.scrollIntoView({ behavior: "smooth", block: "start" })} />
      </div>

      {open && (() => {
        const active = rows.filter((r) => r.status === "active");
        const wk = currentWeek();
        const go = (id: string, tab = "suivi") => nav(`/coach/cliente/${id}?onglet=${tab}`);
        const close = <button className="btn btn-sm btn-ghost" onClick={() => setOpen(null)}>Fermer ✕</button>;
        if (open === "checkins") {
          const done = active.filter((r) => r.lastCheckin?.week_start === wk);
          const missing = active.filter((r) => r.lastCheckin?.week_start !== wk);
          return (
            <section className="card card-lg stack">
              <div className="row-between"><h2 className="h2" style={{ fontSize: 20 }}>Check-ins de la semaine</h2>{close}</div>
              <div className="stack-sm">
                <b className="small">✅ Ont fait leur check-in ({done.length})</b>
                {done.length === 0 && <div className="small muted">Personne pour l'instant.</div>}
                {done.map((r) => (
                  <Person key={r.id} r={r} onClick={() => go(r.id)}
                    detail={r.lastCheckin ? `Confiance ${r.lastCheckin.confidence}/10 · stress ${r.lastCheckin.stress}/10` : ""} />
                ))}
              </div>
              <div className="stack-sm">
                <b className="small">⏳ Pas encore ({missing.length})</b>
                {missing.length === 0 && <div className="small muted">Tout le monde l'a fait 🎉</div>}
                {missing.map((r) => (
                  <Person key={r.id} r={r} onClick={() => (isHead ? nav(`/coach/messages?onglet=prive&cliente=${r.id}`) : go(r.id))}
                    detail={r.lastCheckin ? `Dernier check-in ${relativeDay(r.lastCheckin.created_at)}` : "Aucun check-in"} action={isHead ? "Lui écrire" : undefined} />
                ))}
              </div>
            </section>
          );
        }
        if (open === "weekend") {
          const list = active.filter((r) => r.nextComp && r.nextComp.date >= weekend.from && r.nextComp.date <= weekend.to)
            .sort((a, b) => a.nextComp!.date.localeCompare(b.nextComp!.date));
          return (
            <section className="card card-lg stack">
              <div className="row-between"><h2 className="h2" style={{ fontSize: 20 }}>En concours ce week-end</h2>{close}</div>
              {list.length === 0 && <div className="small muted">Aucune cliente en concours ce week-end.</div>}
              {list.map((r) => {
                const c = r.nextComp!;
                return <Person key={r.id} r={r} onClick={() => go(r.id)}
                  detail={`${fmtDay(c.date)} · ${[c.event, c.height, c.location].filter(Boolean).join(" · ")}`} />;
              })}
            </section>
          );
        }
        return (
          <section className="card card-lg stack">
            <div className="row-between"><h2 className="h2" style={{ fontSize: 20 }}>Clientes actives ({active.length})</h2>{close}</div>
            {active.map((r) => <Person key={r.id} r={r} onClick={() => go(r.id)} detail={r.program ? programLabel(r) : ""} />)}
          </section>
        );
      })()}

      {reports.length > 0 && (
        <section className="stack">
          <h2 className="h2" style={{ fontSize: 20 }}>📝 Comptes rendus à lire</h2>
          <div className="cards">
            {reports.map((x) => {
              const r = byId.get(x.rider_id);
              return (
                <div key={x.id} className="card card-lg stack-sm">
                  <div className="row"><Avatar path={r?.avatar_path} name={r?.first_name ?? "?"} size={32} /><span className="bold">{r?.first_name} {r?.last_name}</span></div>
                  <div className="small">{x.session}</div>
                  <div className="tiny muted">Par {x.author} · {relativeDay(x.created_at)}</div>
                  <button className="btn btn-sm" style={{ alignSelf: "flex-start" }} onClick={() => nav(`/coach/cliente/${x.rider_id}?onglet=seances`)}>Lire</button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isHead && <section className="stack" id="a-traiter" style={{ scrollMarginTop: 80 }}>
        <h2 className="h2" style={{ fontSize: 20 }}>À traiter en priorité</h2>
        {alerts.length === 0 && <div className="empty">Rien à traiter : toutes tes clientes vont bien. Profite !</div>}
        <div className="cards">
          {alerts.map((a) => {
            const r = byId.get(a.rider_id);
            const act = ACTION[a.kind] ?? { label: "Ouvrir la fiche", tab: "suivi" };
            return (
              <div key={`${a.kind}-${a.ref_key}`} className={`card card-lg stack-sm ${a.kind === "urgent" ? "card-urgent" : ""}`}>
                <div className="row-between">
                  <div className="row"><Avatar path={r?.avatar_path} name={r?.first_name ?? "?"} size={32} /><span className="bold">{r?.first_name} {r?.last_name?.slice(0, 1)}{r?.last_name ? "." : ""}</span></div>
                  <span className={`tag ${a.kind === "message_waiting" || a.kind === "appointment" || a.kind === "new_signup" || a.kind === "interest" ? "tag-vert" : "tag-rose"}`} style={a.kind === "urgent" ? { background: "#B3261E", color: "#fff" } : undefined}>{ALERT_LABEL[a.kind] ?? a.kind}</span>
                </div>
                <div className="small" style={{ color: "#3D524B" }}>{a.detail}</div>
                <div className="tiny muted">{relativeDay(a.created_at)}</div>
                <div className="row wrap">
                  <button className="btn btn-sm" onClick={() => nav(act.tab === "messages" ? `/coach/messages?onglet=prive&cliente=${a.rider_id}` : `/coach/cliente/${a.rider_id}?onglet=${act.tab}`)}>{act.label}</button>
                  {a.kind === "program_end" && r && <FinishButton p={r} onDone={reload} small />}
                  {a.kind === "deletion" && <button className="btn btn-sm btn-light" onClick={async () => { await supabase.from("deletion_requests").delete().eq("id", a.ref_key); reload(); }}>Annuler la demande</button>}
                  {a.kind !== "deletion" && <button className="btn btn-sm btn-light" onClick={() => dismiss(a)}>C'est fait</button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>}

      <section className="stack">
        <div className="row-between wrap">
          <h2 className="h2" style={{ fontSize: 20 }}>Toutes les clientes</h2>
          <div className="pills" role="group" aria-label="Filtrer les clientes">
            {([["all", "Toutes"], ["todo", "À traiter"], ["weekend", "Concours ce week-end"], ["alumni", "Anciennes"], ["archived", "Archivées"]] as [Filter, string][]).map(([k, l]) => (
              <button key={k} className="pill" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="empty">Aucune cliente pour l'instant. <Link to="/coach/inviter">Invite ta première cliente</Link>.</div>
        ) : (
          <div className="table-box">
            <table className="list">
              <thead><tr><th>Cliente</th><th>Programme</th><th>Avancée</th><th>Dernier check-in</th><th>Confiance</th><th>Prochain concours</th></tr></thead>
              <tbody>
                {shown.map((r) => <Row noPush={!!devices && r.status === "active" && !!r.activated_at && !devices.has(r.id)} key={r.id} r={r} onOpen={() => nav(`/coach/cliente/${r.id}`)} settings={settings} />)}
                {shown.length === 0 && <tr><td colSpan={6} className="muted">Aucune cliente dans ce filtre.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

type Panel = "active" | "checkins" | "weekend";

// Case chiffrée du haut : on touche pour voir qui est derrière le chiffre
function Kpi({ label, value, note, open, onClick }: { label: string; value: number | string; note: string; open?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="kpi kpi-btn" aria-expanded={open} onClick={onClick}>
      <div className="small muted" style={{ fontWeight: 500 }}>{label}</div>
      <div className="v">{value}</div>
      <div className="small muted">{note}</div>
      <div className="tiny kpi-see">{open ? "Masquer ▲" : "Voir qui ▼"}</div>
    </button>
  );
}

function Person({ r, detail, onClick, action = "Voir sa fiche" }: { r: ClientRow; detail: string; onClick: () => void; action?: string }) {
  return (
    <button type="button" className="person-row" onClick={onClick}>
      <Avatar path={r.avatar_path} name={r.first_name} size={32} />
      <span className="grow" style={{ textAlign: "left" }}>
        <span className="bold">{r.first_name} {r.last_name}</span>
        {detail && <span className="tiny muted" style={{ display: "block" }}>{detail}</span>}
      </span>
      <span className="tiny" style={{ color: "var(--vert-fonce)", whiteSpace: "nowrap" }}>{action} ›</span>
    </button>
  );
}

function fmtDay(iso: string) {
  const d = new Date(iso + "T12:00:00");
  const s = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Row({ r, onOpen, settings, noPush }: { r: ClientRow; onOpen: () => void; settings: ReturnType<typeof useMe>["settings"]; noPush?: boolean }) {
  const prog = programProgress(r, settings);
  const t = r.trend;
  return (
    <tr className="clickable" onClick={onOpen} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
      <td>
        <div className="row"><Avatar path={r.avatar_path} name={r.first_name} size={30} />
          <div><Link to={`/coach/cliente/${r.id}`} className="bold" style={{ color: "inherit", textDecoration: "none" }} onClick={(e) => e.stopPropagation()}>{r.first_name} {r.last_name}</Link>
            {r.alerts.length > 0 && <div className="tiny" style={{ color: "var(--rose-texte)" }}>{r.alerts.map((a) => ALERT_LABEL[a.kind]).join(" · ")}</div>}
            {!r.activated_at && <div className="tiny muted">Invitation pas encore ouverte</div>}
            {noPush && <div className="tiny muted">🔕 Ne reçoit pas les notifications</div>}
            {r.pause_until && r.pause_until >= todayISO() && <div className="tiny" style={{ color: "var(--vert)" }}>⏸️ En pause jusqu'au {fmtShort(r.pause_until)}</div>}
          </div></div>
      </td>
      <td>{r.program ? programLabel(r) : "—"}</td>
      <td className="muted">{r.status === "alumni" ? "Ancienne cliente" : r.status === "archived" ? "Archivée" : prog?.label ?? (r.program === "club" ? "Abonnée" : "—")}</td>
      <td className="muted">{r.lastCheckin ? relativeDay(r.lastCheckin.created_at) : "Aucun"}</td>
      <td>
        {!t && r.lastCheckin && <span className="bold">{r.lastCheckin.confidence} </span>}
        {!t && !r.lastCheckin && <span className="muted">Pas encore de données</span>}
        {t && t.to < t.from && <span className="tag tag-rose">{t.from} → {t.to} en baisse</span>}
        {t && t.to > t.from && <span className="tag tag-vert">{t.from} → {t.to} en hausse</span>}
        {t && t.to === t.from && <span className="bold">{t.to} stable</span>}
      </td>
      <td className="muted">{r.nextComp ? `${fmtShort(r.nextComp.date)}${r.nextComp.location ? ` · ${r.nextComp.location}` : ""}` : "—"}</td>
    </tr>
  );
}
