import { callFunction, supabase } from "./supabase";

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

// « iPhone iOS 17.2 », « Android 14 »… (pour comprendre ce qui bloque)
export function deviceLabel() {
  const ua = navigator.userAgent;
  const ios = ua.match(/OS (\d+)[._](\d+)/);
  if (isIOS()) return `iPhone iOS ${ios ? `${ios[1]}.${ios[2]}` : "?"}`;
  const and = ua.match(/Android (\d+(?:\.\d+)?)/);
  if (and) return `Android ${and[1]}`;
  return /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Autre";
}

// Les notifications n'existent sur iPhone qu'à partir d'iOS 16.4
export function iosTooOld() {
  const m = navigator.userAgent.match(/OS (\d+)[._](\d+)/);
  if (!isIOS() || !m) return false;
  const v = Number(m[1]) + Number(m[2]) / 100;
  return v < 16.04;
}

// Garde une trace de l'état des notifications de ce téléphone (lu par Christina)
export async function reportPushEnv(userId: string, state: string, error: string | null = null) {
  try {
    await supabase.from("push_env").upsert({
      user_id: userId, state, device: deviceLabel(), standalone: isStandalone(), error, updated_at: new Date().toISOString(),
    });
  } catch { /* rien */ }
}

// navigator.serviceWorker.ready peut attendre indéfiniment : on abandonne au bout de 10 s
async function swReady() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error(
      "L'appli n'est pas encore prête sur ce téléphone. Ferme-la complètement (balaie-la vers le haut), rouvre-la par l'icône Évolution, puis réessaie.",
    )), 10000)),
  ]);
}

export function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function urlB64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export async function currentPushState(): Promise<"unsupported" | "denied" | "on" | "off"> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function sameKey(sub: PushSubscription, publicKey: string) {
  const k = sub.options?.applicationServerKey;
  if (!k) return true;
  const a = new Uint8Array(k);
  const b = urlB64ToUint8Array(publicKey);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

// Renvoie false si le serveur sait que cet abonnement ne marche plus
async function saveSubscription(sub: PushSubscription) {
  const j = sub.toJSON();
  const { data, error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: j.endpoint!, p_p256dh: j.keys!.p256dh, p_auth: j.keys!.auth,
  });
  if (error) throw error;
  return data !== false;
}

async function subscribe(reg: ServiceWorkerRegistration, fresh: boolean) {
  const { publicKey } = await callFunction<{ publicKey: string }>("push", { type: "vapid" });
  let sub = await reg.pushManager.getSubscription();
  if (sub && (fresh || !sameKey(sub, publicKey))) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  const key = urlB64ToUint8Array(publicKey);
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  if (!(await saveSubscription(sub))) {
    // Abonnement abandonné par Apple / Google : on en crée un neuf
    await sub.unsubscribe().catch(() => undefined);
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await saveSubscription(sub);
  }
}

// Active les notifications sur cet appareil (à appeler après un clic).
// Repart toujours d'un abonnement neuf : répare les abonnements devenus muets.
export async function enablePush() {
  if (!pushSupported()) {
    throw new Error(isIOS() && !isStandalone()
      ? "Tu es dans Safari, pas dans l'appli : ouvre l'appli en touchant l'icône Évolution sur ton écran d'accueil, puis réessaie ici."
      : "Les notifications ne sont pas disponibles sur ce navigateur.");
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Les notifications ont été refusées. Va dans les Réglages du téléphone, puis Notifications, puis Évolution, et autorise-les.");
  const reg = await swReady();
  await subscribe(reg, true);
  setTurnedOff(false);
}

// À chaque ouverture de l'appli : si les notifications sont autorisées,
// on s'assure que cet appareil est bien enregistré pour la personne connectée.
let synced: string | null = null;
function turnedOff() {
  try { return localStorage.getItem("push-off") === "1"; } catch { return false; }
}
function setTurnedOff(off: boolean) {
  try { if (off) localStorage.setItem("push-off", "1"); else localStorage.removeItem("push-off"); } catch { /* rien */ }
}
export async function syncPush(userId: string) {
  if (synced === userId || !pushSupported() || Notification.permission !== "granted" || turnedOff()) return;
  synced = userId;
  try {
    const reg = await swReady();
    await subscribe(reg, false);
  } catch (e) {
    synced = null;
    console.warn("syncPush", e);
  }
}

// Envoie une notification de test à soi-même
export async function testPush() {
  return callFunction<{ devices: number; sent: number }>("push", { type: "test" });
}
export async function disablePush() {
  setTurnedOff(true); // ne pas réactiver tout seul aux prochaines ouvertures
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe();
  }
}
