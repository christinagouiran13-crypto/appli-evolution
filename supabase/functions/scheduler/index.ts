// Messages automatiques — appelé toutes les 15 minutes par la base.
// Chaque message n'est envoyé qu'une fois grâce au journal auto_message_log.
import { adminClient, checkInternal, cors, json, sendPush, truncate } from "../_shared/common.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";

const TZ = "Europe/Paris";

// Date et heure actuelles à Paris
function parisNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    weekday: parts.weekday as string, // "Tue"…
  };
}

function addDays(isoDate: string, n: number) {
  const d = new Date(isoDate + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function mondayOf(isoDate: string) {
  const d = new Date(isoDate + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(isoDate, -dow);
}

function isoWeekNumber(isoDate: string) {
  const d = new Date(isoDate + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

function fill(tpl: string, rider: Rider, extra: Record<string, string> = {}) {
  let out = tpl
    .replaceAll("{prenom}", rider.first_name ?? "")
    .replaceAll("{cavaliere}", rider.gender === "m" ? "cavalier" : "cavalière");
  for (const [k, v] of Object.entries(extra)) out = out.replaceAll(`{${k}}`, v);
  return out.replace(/\{[a-z_]+\}/g, "").replace(/\s+$/g, "").trim();
}

type Rider = {
  id: string; first_name: string; gender: string; program: string | null; program_start: string | null;
  created_at: string; activated_at: string | null; notif_prefs: Record<string, boolean>;
  pause_until: string | null; pause_days: number; is_junior: boolean;
};

type Ctx = {
  db: SupabaseClient;
  coachId: string;
  templates: Record<string, { body: string; enabled: boolean; variants: string[] | null }>;
  sent: string[];
  chat: Set<string>; // échange dans la conversation privée depuis moins de 48 h
  hold: Set<string>; // message automatique depuis moins de 3 jours
  unsure: boolean; // listes incomplètes (erreur de lecture) : aucune relance, par prudence
  weekday: string;
};

// Messages « prendre des nouvelles » : jamais deux de suite, ni juste après un échange
const NUDGES = new Set(["tuesday", "no_checkin_7d", "session_reminder", "junior_midway"]);

// Envoie un message automatique (conversation privée + notification), une seule fois.
async function deliver(
  ctx: Ctx, rider: Rider, code: string, logCode: string, refKey: string,
  pref: string, url: string, extra: Record<string, string> = {},
) {
  const tpl = ctx.templates[code];
  if (!tpl || !tpl.enabled) return;
  const nudge = NUDGES.has(logCode);
  if (nudge) {
    if (ctx.unsure || ctx.chat.has(rider.id)) return;
    // Le message du mardi reste prioritaire ; les autres relances partent du mercredi au dimanche,
    // jamais moins de 3 jours après un autre message automatique.
    if (logCode !== "tuesday" && (ctx.hold.has(rider.id) || ctx.weekday === "Mon" || ctx.weekday === "Tue")) return;
  }
  // Plusieurs versions : chaque cavalière reçoit la suivante de celle qu'elle a eue la dernière fois
  const versions = [tpl.body, ...(tpl.variants ?? [])].filter((v) => v && v.trim());
  let variant = 0;
  if (versions.length > 1) {
    const { data: last } = await ctx.db.from("auto_message_log").select("variant")
      .eq("rider_id", rider.id).eq("template", code).not("variant", "is", null)
      .order("sent_at", { ascending: false }).limit(1).maybeSingle();
    variant = last ? ((last.variant as number) + 1) % versions.length : 0;
  }
  const log = versions.length > 1 || tpl.variants
    ? { rider_id: rider.id, code: logCode, ref_key: refKey, template: code, variant }
    : { rider_id: rider.id, code: logCode, ref_key: refKey };
  const { error: logErr } = await ctx.db.from("auto_message_log").insert(log);
  if (logErr) return; // déjà envoyé
  const text = fill(versions[variant] ?? tpl.body, rider, extra);
  await ctx.db.from("messages").insert({
    thread_rider_id: rider.id, sender_id: ctx.coachId, kind: "auto", body: text,
  });
  if (rider.notif_prefs?.[pref] !== false) {
    await sendPush(ctx.db, [rider.id], { title: "Christina", body: truncate(text), url });
  }
  ctx.sent.push(`${code}:${rider.first_name}`);
  if (nudge) ctx.hold.add(rider.id);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = adminClient();
  if (!(await checkInternal(req, db))) return json({ error: "forbidden" }, 403);

  const body = await req.json().catch(() => ({}));
  const now = body.now ? new Date(body.now) : new Date(); // « now » permet de tester
  const { date: today, hour, weekday } = parisNow(now);
  const tomorrow = addDays(today, 1);
  const yesterday = addDays(today, -1);

  const { data: coach } = await db.from("profiles").select("id").eq("role", "coach").eq("team_coach", false).order("created_at").limit(1).single();
  if (!coach) return json({ skipped: "no coach" });

  let { data: tpls, error: tplErr } = await db.from("auto_messages").select("code, body, enabled, variants");
  // Base pas encore mise à jour (pas de versions en plus) : on garde le texte principal
  if (tplErr) ({ data: tpls } = await db.from("auto_messages").select("code, body, enabled"));
  const ctx: Ctx = {
    db, coachId: coach.id, sent: [], chat: new Set(), hold: new Set(), unsure: false, weekday,
    templates: Object.fromEntries((tpls ?? []).map((t) => [t.code, t])),
  };

  const { data: settings } = await db.from("app_settings").select("program_weeks").single();
  const weeks = (settings?.program_weeks ?? { starter90: 12, levelup180: 26 }) as Record<string, number>;

  const { data: riderRows } = await db.from("profiles")
    .select("id, first_name, gender, program, program_start, created_at, activated_at, notif_prefs, pause_until, pause_days, is_junior")
    .eq("role", "rider").eq("status", "active").not("activated_at", "is", null);
  // Accompagnement terminé (date de fin dépassée) : plus aucun message automatique
  // Prénom de la coach qui fait la séance (Christina par défaut)
  const names = new Map<string, string>();
  const coachName = async (id: string | null) => {
    const key = id ?? coach.id;
    if (!names.has(key)) {
      const { data } = await db.from("profiles").select("first_name").eq("id", key).maybeSingle();
      names.set(key, data?.first_name ?? "Christina");
    }
    return names.get(key)!;
  };
  // Level Up Junior : 3 mois (12 semaines), comme Junior 90
  const programWeeks = (r: Rider) =>
    r.program === "levelup180" && r.is_junior ? 12 : (weeks[r.program ?? ""] ?? (r.program === "starter90" ? 12 : 26));
  const ended = (r: Rider) =>
    (r.program === "starter90" || r.program === "levelup180") && !!r.program_start &&
    today > addDays(r.program_start, programWeeks(r) * 7 + (r.pause_days ?? 0));
  // En pause (vacances…) : aucun message automatique
  const paused = (r: Rider) => !!r.pause_until && r.pause_until >= today;
  const riders = ((riderRows ?? []) as Rider[]).filter((r) => !ended(r) && !paused(r));
  const byId = new Map(riders.map((r) => [r.id, r]));

  // Pas de message « prendre des nouvelles » si :
  //  - un échange a eu lieu dans la conversation privée dans les 48 dernières heures ;
  //  - un message automatique est déjà parti dans les 3 derniers jours.
  // Lecture page par page : la base ne renvoie que 1000 lignes à la fois, sinon des cavalières
  // manqueraient dans ces listes et recevraient la relance quand même.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("messages").select("id, thread_rider_id")
      .not("thread_rider_id", "is", null).neq("kind", "auto")
      .gte("created_at", new Date(now.getTime() - 48 * 3600 * 1000).toISOString())
      .order("id").range(from, from + 999);
    if (error) { ctx.unsure = true; break; }
    for (const m of data ?? []) ctx.chat.add(m.thread_rider_id as string);
    if ((data ?? []).length < 1000) break;
  }
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("messages").select("id, thread_rider_id")
      .not("thread_rider_id", "is", null).eq("kind", "auto")
      .gte("created_at", new Date(now.getTime() - 3 * 86400 * 1000).toISOString())
      .order("id").range(from, from + 999);
    if (error) { ctx.unsure = true; break; }
    for (const m of data ?? []) ctx.hold.add(m.thread_rider_id as string);
    if ((data ?? []).length < 1000) break;
  }

  // 1. Message du mardi (à partir de 9 h), deux versions en alternance
  if (weekday === "Tue" && hour >= 9) {
    const week = mondayOf(today);
    const code = isoWeekNumber(today) % 2 === 0 ? "tuesday_a" : "tuesday_b";
    // Check-in de la semaine déjà fait (depuis lundi) : pas de message
    const { data: done, error } = await db.from("checkins").select("rider_id").eq("week_start", week);
    const checked = new Set((done ?? []).map((c) => c.rider_id as string));
    for (const r of riders) {
      if (error || checked.has(r.id)) continue;
      await deliver(ctx, r, code, "tuesday", week, "checkin", "/checkin");
    }
  }

  // 2. Veille de concours (à partir de 18 h)
  if (hour >= 18) {
    const { data: comps } = await db.from("competitions").select("id, rider_id").eq("date", tomorrow);
    for (const c of comps ?? []) {
      const r = byId.get(c.rider_id);
      if (r) await deliver(ctx, r, "eve_competition", "eve_competition", c.id, "competition", "/routine");
    }
  }

  // 3. Lendemain de concours (à partir de 10 h) si le débrief n'est pas fait
  if (hour >= 10) {
    const { data: comps } = await db.from("competitions").select("id, rider_id").eq("date", yesterday);
    for (const c of comps ?? []) {
      const r = byId.get(c.rider_id);
      if (!r) continue;
      const { count } = await db.from("debriefs").select("id", { count: "exact", head: true }).eq("competition_id", c.id);
      if (!count) await deliver(ctx, r, "after_competition", "after_competition", c.id, "competition", `/concours/debrief?concours=${c.id}`);
    }
  }

  // 4. Relance douce : 7 jours sans check-in (à partir de 10 h)
  if (hour >= 10) {
    for (const r of riders) {
      const { data: last } = await db.from("checkins").select("id, created_at")
        .eq("rider_id", r.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      let since = new Date(last?.created_at ?? r.activated_at!);
      // Après une pause, les 7 jours repartent de la fin de la pause
      if (r.pause_until) {
        const back = new Date(addDays(r.pause_until, 1) + "T08:00:00Z");
        if (back > since) since = back;
      }
      if (now.getTime() - since.getTime() >= 7 * 86400000) {
        await deliver(ctx, r, "no_checkin_7d", "no_checkin_7d", last?.id ?? "none", "checkin", "/checkin");
      }
    }
  }

  // 5. Veille de séance (à partir de 18 h)
  if (hour >= 18) {
    const start = new Date(`${tomorrow}T00:00:00Z`);
    const { data: sessions } = await db.from("sessions").select("id, rider_id, scheduled_at, visio_url, coach_id")
      .eq("done", false)
      .gte("scheduled_at", new Date(start.getTime() - 3 * 3600000).toISOString())
      .lt("scheduled_at", new Date(start.getTime() + 27 * 3600000).toISOString());
    for (const s of sessions ?? []) {
      if (parisNow(new Date(s.scheduled_at)).date !== tomorrow) continue;
      const r = byId.get(s.rider_id);
      if (!r) continue;
      const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })
        .format(new Date(s.scheduled_at)).replace(":", " h ");
      await deliver(ctx, r, "eve_session", "eve_session", s.id, "session", "/", {
        heure, lien: s.visio_url ? `Lien de la visio : ${s.visio_url}` : "", coach: await coachName(s.coach_id),
      });
    }
  }

  // 5 bis. Une heure avant la séance : rappel avec le lien de la visio
  {
    const { data: soon } = await db.from("sessions").select("id, rider_id, scheduled_at, visio_url, coach_id")
      .eq("done", false)
      .gte("scheduled_at", new Date(now.getTime() + 30 * 60000).toISOString())
      .lte("scheduled_at", new Date(now.getTime() + 75 * 60000).toISOString());
    for (const s of soon ?? []) {
      const r = byId.get(s.rider_id);
      if (!r) continue;
      await deliver(ctx, r, "hour_session", "hour_session", s.id, "session", "/seances", {
        lien: s.visio_url ? `Lien de la visio : ${s.visio_url}` : "", coach: await coachName(s.coach_id),
      });
    }
  }

  // 6. Une semaine avant la fin de Starter 90 (à partir de 10 h)
  if (hour >= 10) {
    for (const r of riders) {
      if (r.program !== "starter90" || !r.program_start) continue;
      const end = addDays(r.program_start, (weeks.starter90 ?? 12) * 7 + (r.pause_days ?? 0));
      if (today >= addDays(end, -7) && today <= end) {
        await deliver(ctx, r, "end_starter", "end_starter", r.program_start, "session", "/seances");
      }
    }
  }

  // 6 bis. Tous les 15 jours : rappel de séance si aucune séance n'est prévue (à partir de 10 h)
  if (hour >= 10) {
    const { data: upcoming } = await db.from("sessions").select("rider_id")
      .eq("done", false).gte("scheduled_at", now.toISOString());
    // Réservée sur Calendly sans date connue : on considère qu'elle a lieu dans les 15 jours
    const { data: recent } = await db.from("sessions").select("rider_id")
      .eq("done", false).is("scheduled_at", null).gte("booked_at", new Date(now.getTime() - 15 * 86400000).toISOString());
    const booked = new Set([...(upcoming ?? []), ...(recent ?? [])].map((s) => s.rider_id));
    for (const r of riders) {
      if (booked.has(r.id)) continue;
      const since = parisNow(new Date(r.activated_at!)).date;
      const days = Math.round((new Date(today + "T12:00:00Z").getTime() - new Date(since + "T12:00:00Z").getTime()) / 86400000);
      if (days < 15) continue;
      await deliver(ctx, r, "session_reminder", "session_reminder", String(Math.floor(days / 15)), "session", "/seances");
    }
  }

  // 6 ter. Juniors : la mission part environ 1 heure après la séance
  {
    const { data: past } = await db.from("sessions").select("id, rider_id")
      .eq("done", false)
      .lte("scheduled_at", new Date(now.getTime() - 3600000).toISOString())
      .gte("scheduled_at", new Date(now.getTime() - 3 * 86400000).toISOString());
    for (const s of past ?? []) {
      if (!byId.has(s.rider_id)) continue;
      const { data: ok } = await db.rpc("deliver_junior_mission", { sid: s.id });
      if (ok) ctx.sent.push(`junior_mission:${byId.get(s.rider_id)!.first_name}`);
    }
  }

  // 6 ter bis. Level Up Junior : une nouvelle mission tous les 15 jours (la 1re le jour du début), à partir de 10 h
  if (hour >= 10) {
    for (const r of riders) {
      if (!r.is_junior || r.program !== "levelup180") continue;
      const { data: ok } = await db.rpc("deliver_levelup_mission", { rider: r.id });
      if (ok) ctx.sent.push(`levelup_mission:${r.first_name}`);
    }
  }

  // 6 quater. Juniors : 7 jours après chaque séance, « comment ça va cette semaine ? »
  // (pas le mardi, jour du message de la semaine : il part alors le lendemain)
  if (hour >= 10 && weekday !== "Tue") {
    const { data: done } = await db.from("sessions").select("id, rider_id, scheduled_at")
      .lte("scheduled_at", new Date(now.getTime() - 7 * 86400000).toISOString())
      .gte("scheduled_at", new Date(now.getTime() - 10 * 86400000).toISOString());
    for (const s of done ?? []) {
      const r = byId.get(s.rider_id);
      if (!r || !r.is_junior) continue;
      const { data: next } = await db.from("sessions").select("scheduled_at, booked_at")
        .eq("rider_id", r.id).eq("done", false)
        .or(`scheduled_at.gt.${now.toISOString()},and(scheduled_at.is.null,booked_at.not.is.null)`)
        .order("scheduled_at", { ascending: true, nullsFirst: false }).limit(1).maybeSingle();
      if (next?.scheduled_at) {
        const d = new Date(next.scheduled_at);
        const date = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
        const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d).replace(":", " h ");
        await deliver(ctx, r, "junior_midway_booked", "junior_midway", s.id, "session", "/seances", { date, heure });
      } else if (next) {
        continue; // réservée mais date inconnue : pas de message
      } else {
        await deliver(ctx, r, "junior_midway", "junior_midway", s.id, "session", "/seances");
      }
    }
  }

  // 7. Badge « 3 mois d'Évolution »
  const threeMonthsAgo = new Date(now);
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  for (const r of riders) {
    const start = r.program_start ? new Date(r.program_start + "T00:00:00Z") : new Date(r.created_at);
    if (start <= threeMonthsAgo) {
      await db.from("badges").upsert({ rider_id: r.id, code: "trois_mois" }, { onConflict: "rider_id,code", ignoreDuplicates: true });
    }
  }

  return json({ today, hour, weekday, sent: ctx.sent, ...(ctx.unsure ? { warning: "relances suspendues : lecture des échanges impossible" } : {}) });
});
