import { tick } from "svelte";
import { channelName, messageSnippet, type Message, type Space } from "@repo/shared";
import { replaceStandardEmoji } from "@repo/shared/emoji";
import { cached, remember, request } from "./api.ts";
import { preview } from "./preview.svelte.ts";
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

// The switch covers this browser and every workspace in it. Notifications start on, so only "off" is remembered.
const offKey = "notify-off";
const askedKey = "notify-asked";

export function canNotify() {
  return "serviceWorker" in navigator && "Notification" in window;
}

function browserNotifies() {
  return canNotify() && Notification.permission === "granted" && !cached<boolean>(offKey);
}

const notificationWorker = () => navigator.serviceWorker.ready;

async function activeSubscription() {
  if (!browserNotifies() || !("PushManager" in window)) return null;
  const worker = await navigator.serviceWorker.getRegistration("/");
  return (await worker?.pushManager.getSubscription()) ?? null;
}

/** "open" can't reach a closed browser, because it has no push service or refused to use it. */
export type BrowserNotifications = "off" | "open" | "push";

export async function browserNotifications(): Promise<BrowserNotifications> {
  if (!browserNotifies()) return "off";
  return (await activeSubscription()) ? "push" : "open";
}

export async function setBrowserNotifications(on: boolean, spaces: Space[]) {
  if (!on) {
    const subscription = await activeSubscription();
    // Workspaces drop the address once the push service says it is gone.
    await subscription?.unsubscribe();
    remember(offKey, true);
    return;
  }
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("Allow notifications for this site in your browser settings.");
  remember(offKey, null);
  await enroll(spaces);
}

/** Nobody has answered here yet, neither the app nor the browser. */
export const shouldAsk = () =>
  canNotify() && Notification.permission === "default" && !cached<boolean>(offKey) && !cached<boolean>(askedKey);

export async function answerAsk(on: boolean, spaces: Space[]) {
  remember(askedKey, true);
  if (on) await setBrowserNotifications(true, spaces);
}

/** Has every workspace push to this browser. A push belongs to the session that asked for it, so each visit asks again. */
export async function enroll(spaces: Space[]) {
  if (!browserNotifies() || !("PushManager" in window) || !spaces.length) return;
  try {
    const subscription = (await subscribe(spaces[0])).toJSON();
    await Promise.allSettled(spaces.map(space => request(`/api/w/${space.id}/push`, subscription)));
  } catch (error) {
    // Brave refuses by default, for one. Notifications still show while a tab is open.
    console.warn("Push isn’t available", error);
  }
}

async function subscribe(space: Space) {
  const worker = await notificationWorker();
  const { key } = await request<{ key: string }>(`/api/w/${space.id}/push-key`);
  const subscription = await worker.pushManager.getSubscription();
  if (subscription) {
    // A previous app on the same origin can leave a subscription bound to its VAPID key.
    const raw = subscription.options.applicationServerKey;
    const current =
      raw &&
      btoa(String.fromCharCode(...new Uint8Array(raw)))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
    if (current === key) return subscription;
    await subscription.unsubscribe();
  }
  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** Whether a line of the message is in view: its channel and thread are open, and nothing is scrolled past or covered. */
function onScreen(room: Room, seq: number) {
  // Workspaces number their messages separately, and the open ones share this page.
  return room.active && [...document.querySelectorAll<HTMLElement>(`[id="m${seq}"]`)].some(row => {
    const timeline = row.closest(".timeline");
    if (!timeline || row.closest("[inert]") || !row.checkVisibility({ visibilityProperty: true })) return false;
    const box = timeline.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    // The composer lies over the end of the timeline.
    const covered = parseFloat(getComputedStyle(timeline).scrollPaddingBottom) || 0;
    return bottom > box.top && top + 20 < box.bottom - covered;
  });
}

/** Tells the person about messages they aren't looking at. */
export async function announce(room: Room, messages: Message[]) {
  await tick();
  // A conversation at its end follows a new message within a frame or two.
  await new Promise(resolve => setTimeout(resolve, 100));
  const attentive = !document.hidden && document.hasFocus();
  const missed = attentive ? messages.filter(message => !onScreen(room, message.seq)) : messages;
  // The server pushes, with a sound of its own, to anyone who doesn't have this workspace in front of them.
  if (!missed.length || ((document.hidden || !room.active) && (await activeSubscription()))) return;
  if (room.state.preferences.notify.sound) alertMessage();
  if (!attentive && browserNotifies()) {
    try {
      const worker = await notificationWorker();
      return void (await Promise.all(missed.map(message => showInSystem(worker, room, message))));
    } catch (error) {
      console.warn("Couldn’t show a notification", error);
    }
  }
  const message = missed.findLast(message => !onScreen(room, message.seq));
  if (message) preview.current = { room, message };
}

function showInSystem(worker: ServiceWorkerRegistration, room: Room, message: Message) {
  const channel = room.channelById(message.channel);
  if (!channel) return;
  return worker.showNotification(`${room.member(message.author).name} · ${channelName(channel, room.everyone)}`, {
    body: messageSnippet(message, 240, true, text => replaceStandardEmoji(text, room.emojiMap)),
    // The same as for a push, so one message never shows twice.
    tag: `${room.space.id}/${channel.id}/${message.seq}`,
    icon: "/icon-192.png",
    silent: true, // The app plays its own sound.
    data: { url: room.messagePath(message) || room.path(channel) },
  });
}
