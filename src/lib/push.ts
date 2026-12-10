import { callFunction, supabase } from "./supabase";

export function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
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
  if (!pushSupported()) throw new Error("Les notifications ne sont pas disponibles sur ce navigateur.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Les notifications ont été refusées. Tu peux les autoriser dans les réglages du téléphone.");
  const reg = await navigator.serviceWorker.ready;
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
    const reg = await navigator.serviceWorker.ready;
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
