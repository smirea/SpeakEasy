import type { Room } from "./room.svelte.ts";

let audio: AudioContext | undefined;

export function enableAudio() {
  if (window.AudioContext) {
    audio ??= new AudioContext();
    void audio.resume();
  }
}

export function alertMessage() {
  if (!audio || audio.state !== "running") return;
  const beep = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime;
  beep.frequency.setValueAtTime(690, start);
  beep.frequency.setValueAtTime(920, start + 0.08);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.exponentialRampToValueAtTime(0.1, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
  beep.connect(gain).connect(audio.destination);
  beep.start(start);
  beep.stop(start + 0.26);
}

export function canPush() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export async function activeSubscription() {
  if (!canPush() || Notification.permission !== "granted") return null;
  const sw = await navigator.serviceWorker.getRegistration("/");
  return (await sw?.pushManager.getSubscription()) ?? null;
}
export async function pushSetting(room: Room, enabled: boolean) {
  if (!enabled) {
    const subscription = await activeSubscription();
    if (subscription) await room.call("push", { endpoint: subscription.endpoint }, "DELETE");
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Allow notifications for this site in your browser settings.");
  await navigator.serviceWorker.register("/service-worker.js");
  const worker = await navigator.serviceWorker.ready;
  const { key } = await room.call<{ key: string }>("push-key");
  let subscription = await worker.pushManager.getSubscription();
  if (subscription) {
    // A previous app on the same origin can leave a subscription bound to its VAPID key.
    const raw = subscription.options.applicationServerKey;
    const current =
      raw &&
      btoa(String.fromCharCode(...new Uint8Array(raw)))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    if (current !== key) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }
  try {
    subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  } catch (err) {
    if ("brave" in navigator && err instanceof Error && err.message.includes("push service error")) {
      throw new Error(
        "Brave couldn’t register for push. In brave://settings/privacy, turn on “Use Google services for push messaging”, then relaunch Brave and try again.",
        { cause: err },
      );
    }
    throw err;
  }
  await room.call("push", subscription.toJSON());
}
