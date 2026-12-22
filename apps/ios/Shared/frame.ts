// Runs in the app's web view, around the sandboxed iframe of one card or artifact. The app sends state in through
// `speakeasyFrame` and receives each request through the `frame` message handler.
import { frameTheme, hostFrame } from "../../web/src/lib/frameHost.ts";

type Native = { postMessage: (value: unknown) => void };
type Settings = { origin: string; page: boolean };
type Theme = { theme: string; dark: boolean; gutterEnd?: string; values: Record<string, string> };

const native = (window as unknown as { webkit: { messageHandlers: { frame: Native } } }).webkit.messageHandlers.frame;
const settings = JSON.parse(document.getElementById("settings")!.textContent!) as Settings;
let position = 0;
let theme: Theme;
let viewer: unknown;

function sendTheme() {
  if (theme) host.send(frameTheme({ ...theme, page: settings.page, position, read: name => theme.values[name] ?? "" }));
}
const host = hostFrame({
  frame: document.querySelector("iframe")!,
  ...settings,
  ready() {
    sendTheme();
    native.postMessage({ type: "ready" });
  },
  viewer(reply) {
    reply.postMessage(settings.page ? { result: viewer } : { error: "The viewer is only available in HTML artifacts." });
    reply.close();
  },
  scroll: value => (position = value),
  height: value => native.postMessage({ type: "height", value }),
  draft: value => native.postMessage({ type: "draft", value }),
  trip: value => native.postMessage({ type: "trip", value: JSON.stringify(value) }),
});

Object.assign(window, {
  speakeasyFrame: {
    theme(next: Theme) {
      theme = next;
      sendTheme();
    },
    viewer: (value: unknown) => (viewer = value),
    trip: (value: unknown) => host.send({ type: "trip", value }),
    focus: (value: unknown) => host.send({ type: "focus", value }),
  },
});
