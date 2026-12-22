// Runs in a hidden web view, which has the WebRTC stack, mixer and recorder a huddle needs. The app owns the socket: it
// passes in what the server says through `speakeasyHuddle`, and sends out what arrives at the `huddle` message handler.
import type { Huddle, Joined, Signal } from "@repo/shared";
import { HuddleEngine } from "../../web/src/lib/huddle.ts";

type Native = { postMessage: (value: unknown) => void };
const native = (window as unknown as { webkit: { messageHandlers: { huddle: Native } } }).webkit.messageHandlers.huddle;

let online = true;
let names: Record<string, string> = {};
/** Reading a recorded slice takes a turn of the event loop, so everything queues to stay in order. */
let queue = Promise.resolve();

function base64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

class Call extends HuddleEngine {
  channel = "";
  peer = "";
  muted = false;
  leaving = false;
  needsAudioResume = false;
  readonly speaking = new Set<string>();
  readonly failed = new Set<string>();
  readonly connected = new Set<string>();
}

const call = new Call({
  get connected() {
    return online;
  },
  sendVoice(data) {
    queue = queue.then(async () => {
      native.postMessage(typeof data === "string" ? { type: "text", value: data } : { type: "audio", value: await base64(data) });
    }).catch(() => {});
  },
  resume: () => native.postMessage({ type: "resume" }),
  toast: value => native.postMessage({ type: "toast", value }),
  member: id => ({ name: names[id] ?? "Someone" }),
});

let last = "";
function report() {
  const { channel, peer, muted, leaving, needsAudioResume, speaking, failed, connected } = call;
  const value = JSON.stringify({ channel, peer, muted, leaving, needsAudioResume,
    speaking: [...speaking], failed: [...failed], connected: [...connected] });
  if (value !== last) native.postMessage({ type: "state", value: (last = value) });
}
setInterval(report, 90);

Object.assign(window, {
  speakeasyHuddle: {
    join(channel: string) {
      call.join(channel);
      // Says it started, even when the microphone is refused before the next report.
      report();
    },
    leave: () => void call.leave(),
    toggleMute: () => call.toggleMute(),
    stopSaving: () => call.stopSaving(),
    resumeAudio: () => void call.resumeAudio(),
    joined: (message: Joined) => call.joined(message),
    signal: (message: Signal) => call.signal(message),
    presence(huddles: Record<string, Huddle>, next: Record<string, string>) {
      names = next;
      call.update(huddles[call.channel]);
    },
    online(next: boolean) {
      online = next;
      if (next) call.reconnect();
      else call.disconnected();
    },
  },
});

native.postMessage({ type: "ready" });
