// Réservation faite sur Calendly depuis l'appli : on note la séance suivante
// comme réservée (date et lien visio si la clé Calendly est configurée).
import { adminClient, cors, json, sendPush } from "../_shared/common.ts";

const CALENDLY = "https://api.calendly.com/scheduled_events/";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = adminClient();
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: u } = await db.auth.getUser(token);
  if (!u?.user) return json({ error: "Connexion requise." }, 401);
  const { data: caller } = await db.from("profiles").select("id, role, status, program, first_name").eq("id", u.user.id).single();
  const body = await req.json().catch(() => ({}));

  // La coach peut réserver pour une cliente (body.rider_id), depuis sa fiche
  let me = caller;
  const byCoach = caller?.role === "coach" && !!body.rider_id;
  if (byCoach) {
    const { data: rider } = await db.from("profiles").select("id, role, status, program, first_name, notif_prefs").eq("id", body.rider_id).single();
    if (!rider || rider.role !== "rider") return json({ error: "Cliente introuvable." }, 404);
    me = rider;
  }
  if (!me || me.role !== "rider" || me.status !== "active") return json({ error: "Réservé aux clientes en cours d'accompagnement." }, 403);

  const eventUri = String(body.event_uri ?? "");
  if (!eventUri.startsWith(CALENDLY)) return json({ error: "Réservation inconnue." }, 400);

  // Déjà enregistrée ?
  const { data: existing } = await db.from("sessions").select("*").eq("calendly_event_uri", eventUri).maybeSingle();
  if (existing) return json({ session: existing });

  // Détails du rendez-vous (date, lien visio) si la clé Calendly est configurée
  let startTime: string | null = null;
  let visio: string | null = null;
  const calToken = Deno.env.get("CALENDLY_TOKEN");
  if (calToken) {
    const r = await fetch(eventUri, { headers: { Authorization: `Bearer ${calToken}` } });
    if (!r.ok) return json({ error: "Réservation introuvable chez Calendly." }, 400);
    const ev = (await r.json()).resource ?? {};
    startTime = ev.start_time ?? null;
    visio = ev.location?.join_url ?? null;
  }

  // Prochaine séance pas encore réservée (ou une nouvelle séance)
  const { data: next } = await db.from("sessions").select("*").eq("rider_id", me.id).eq("done", false)
    .is("booked_at", null).is("scheduled_at", null).order("number", { ascending: true }).limit(1).maybeSingle();
  const fields = { booked_at: new Date().toISOString(), scheduled_at: startTime, calendly_event_uri: eventUri, ...(visio ? { visio_url: visio } : {}) };
  let session;
  if (next) {
    ({ data: session } = await db.from("sessions").update(fields).eq("id", next.id).select().single());
  } else {
    const { data: last } = await db.from("sessions").select("number").eq("rider_id", me.id)
      .order("number", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    ({ data: session } = await db.from("sessions").insert({
      rider_id: me.id, number: (last?.number ?? 0) + 1,
      theme: me.program === "levelup180" ? "Séance mensuelle" : "Séance", ...fields,
    }).select().single());
  }
  await db.from("appointment_requests").update({ status: "done" }).eq("rider_id", me.id).eq("status", "pending");

  // Réservée par la coach : la cliente est prévenue (sauf juniors, qui ont déjà leur message de mission)
  if (byCoach && session) {
    const { data: rider } = await db.from("profiles").select("is_junior, notif_prefs").eq("id", me.id).single();
    if (!rider?.is_junior) {
      const quand = session.scheduled_at
        ? " le " + new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(session.scheduled_at)).replace(":", " h ")
        : "";
      const text = `Ta séance ${session.number ?? ""}${session.theme ? ` (${session.theme})` : ""} est réservée${quand}. Tu reçois aussi la confirmation par e-mail. À très vite !`;
      const { data: head } = await db.from("profiles").select("id").eq("role", "coach").eq("team_coach", false).order("created_at").limit(1).single();
      await db.from("messages").insert({ thread_rider_id: me.id, sender_id: head?.id ?? caller!.id, kind: "auto", body: text });
      if (rider?.notif_prefs?.session !== false) {
        await sendPush(db, [me.id], { title: "Christina", body: text, url: "/seances" });
      }
    }
  }
  return json({ session });
});
