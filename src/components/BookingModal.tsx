import { useEffect, useState } from "react";
import { callFunction, supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { Modal } from "./Modal";
import { Celebration } from "./Celebration";

// Réservation Calendly dans l'appli : la réservation est détectée automatiquement
export function BookingModal({ onClose, onBooked, bilan, rider }: {
  onClose: () => void; onBooked: () => void; bilan?: boolean;
  rider?: { id: string; first_name: string; last_name: string | null; email: string | null; is_junior: boolean }; // réservation faite par la coach
}) {
  const { profile: me, settings } = useAuth();
  const profile = rider ?? me;
  const [done, setDone] = useState<{ number: number | null } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const who = rider?.id ?? me?.id;
  useEffect(() => {
    if (!who) return;
    supabase.rpc("booking_url", { rider: who, bilan: !!bilan }).then(({ data }) => setLink((data as string) || settings?.calendly_url || null));
  }, [who, bilan, settings?.calendly_url]);

  useEffect(() => {
    const onMsg = async (e: MessageEvent) => {
      if (!/^https:\/\/([a-z0-9-]+\.)?calendly\.com$/.test(e.origin)) return;
      const d = e.data as { event?: string; payload?: { event?: { uri?: string } } };
      if (d?.event !== "calendly.event_scheduled") return;
      try {
        const r = await callFunction<{ session: { number: number | null } }>("booking", { event_uri: d.payload?.event?.uri ?? "", rider_id: rider?.id });
        setDone({ number: r.session?.number ?? null });
        onBooked();
      } catch (e2) {
        setErr((e2 as Error).message + " Ta réservation chez Calendly est bien faite : préviens Christina.");
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [onBooked, rider?.id]);

  if (!settings || !profile || !link) return null;
  let url: URL;
  try { url = new URL(link); } catch { url = new URL(settings.calendly_url); }
  url.searchParams.set("embed_domain", location.host);
  url.searchParams.set("embed_type", "Inline");
  url.searchParams.set("hide_gdpr_banner", "1");
  url.searchParams.set("name", `${profile.first_name} ${profile.last_name ?? ""}`.trim());
  if (profile.email) url.searchParams.set("email", profile.email);

  if (done) {
    return (
      <Celebration title={done.number ? `Séance ${done.number} réservée !` : "Séance réservée !"} onClose={onClose}>
        <p style={{ margin: 0 }}>
          {rider
            ? `${rider.first_name} reçoit la confirmation par e-mail et un message dans l'appli. C'est aussi dans ton Calendly.`
            : profile.is_junior
            ? "Tu reçois la confirmation par e-mail. Après la séance, ta nouvelle mission arrivera dans tes messages."
            : "Tu reçois la confirmation par e-mail. Christina est prévenue."}
        </p>
      </Celebration>
    );
  }

  return (
    <Modal title={rider ? `Réserver pour ${rider.first_name}` : "Réserver ma séance"} onClose={onClose}>
      <p className="small muted" style={{ margin: 0 }}>{rider
        ? `Son nom et son e-mail sont déjà remplis. Choisis le créneau : il s'ajoute à ton Calendly et à ses séances.`
        : `${settings.slots_text} Choisis ton créneau ci-dessous.`}</p>
      {err && <div className="error">{err}</div>}
      <iframe title="Agenda de réservation" src={url.toString()} style={{ width: "100%", height: "70dvh", minHeight: 520, border: 0, borderRadius: 16, background: "#fff" }} />
    </Modal>
  );
}
