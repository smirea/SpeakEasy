import { goto } from "$app/navigation";
import { channelName, excerpt, type Channel, type Message } from "@repo/shared";
import { cached, remember } from "./api.ts";
import type { Room } from "./room.svelte.ts";

let audio: AudioContext | undefined;

export async function enableAudio() {
  if (window.AudioContext) {
    audio ??= new AudioContext();
    if (audio.state !== "running") await audio.resume().catch(() => {});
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

async function notificationWorker() {
  await navigator.serviceWorker.register("/service-worker.js");
  return navigator.serviceWorker.ready;
}

async function activeSubscription() {
  if (!canPush() || Notification.permission !== "granted") return null;
  const sw = await navigator.serviceWorker.getRegistration("/");
  return (await sw?.pushManager.getSubscription()) ?? null;
}

export type NotificationMode = "off" | "open" | "push";

function openTabKey(room: Room) {
  return `room:${room.user}:${room.space.id}:notify-open`;
}

function openTabEnabled(room: Room) {
  return "Notification" in window && Notification.permission === "granted" && cached<boolean>(openTabKey(room));
}

export async function notificationMode(room: Room): Promise<NotificationMode> {
  if (openTabEnabled(room)) return "open";
  const subscription = await activeSubscription();
  if (!subscription) return "off";
  const { enabled } = await room.call<{ enabled: boolean }>("push-status", { endpoint: subscription.endpoint });
  return enabled ? "push" : "off";
}

export async function setNotificationMode(room: Room, _current: NotificationMode, next: NotificationMode) {
  if (next !== "off" && Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted")
    throw new Error("Allow notifications for this site in your browser settings.");
  if (next === "push") await subscribe(room);
  else {
    const subscription = await activeSubscription();
    if (subscription) await room.call("push", { endpoint: subscription.endpoint }, "DELETE");
  }
  remember(openTabKey(room), next === "open" ? true : null);
}

export function notifyInTab(room: Room, channel: Channel, message: Message, fallbackToast = false) {
  if (!openTabEnabled(room)) return false;
  const title = `${room.member(message.author).name} · ${channelName(channel, room.members)}`;
  const url = room.path(channel) + (message.thread ? `?thread=${message.thread}` : "");
  const options = {
    body: excerpt(message).text,
    tag: `${room.space.id}/${channel.id}/${message.seq}`,
    icon: "/icon-192.png",
    silent: true, // The workspace sound preference already controls the alert tone.
  };
  try {
    const note = new Notification(title, options);
    note.onclick = () => {
      note.close();
      window.focus();
      void goto(url);
    };
    return true;
  } catch (error) {
    // Some mobile browsers only support notifications through a service worker.
    if (!(error instanceof TypeError) || !("serviceWorker" in navigator)) return false;
    void notificationWorker()
      .then(worker => worker.showNotification(title, { ...options, data: { url } }))
      .catch(() => { if (fallbackToast) room.notification = message; });
    return true;
  }
}

async function subscribe(room: Room) {
  const worker = await notificationWorker();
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
        "Brave couldn’t register for push. Choose “While this tab is open” or turn on “Use Google services for push messaging” at brave://settings/privacy and relaunch Brave.",
        { cause: err },
      );
    }
    throw err;
  }
  await room.call("push", subscription.toJSON());
}
