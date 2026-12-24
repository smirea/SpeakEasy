// Runs in the app's web view, around the sandboxed iframe with one piece of an agent's HTML. The app sends state in
// through `speakeasyFrame` and receives each request through the `frame` message handler.
import type { FrameMessage } from "@repo/shared";
import { frameTheme, hostFrame } from "../../web/src/lib/frameHost.ts";

type Native = { postMessage: (value: unknown) => void };
type Settings = { origin: string; page: boolean; fill: boolean };
type Theme = { theme: string; dark: boolean; gutters: Record<string, string>; values: Record<string, string> };

const native = (window as unknown as { webkit: { messageHandlers: { frame: Native } } }).webkit.messageHandlers.frame;
const settings = JSON.parse(document.getElementById("settings")!.textContent!) as Settings;
let position = 0;
let theme: Theme;

function sendTheme() {
  if (theme) host.send(frameTheme({ ...theme, fill: settings.fill, position, read: name => theme.values[name] ?? "" }));
}
const host = hostFrame({
  frame: document.querySelector("iframe")!,
  ...settings,
  ready() {
    sendTheme();
    native.postMessage({ type: "ready" });
  },
  scroll: value => (position = value),
  height: value => native.postMessage({ type: "height", value }),
  draft: value => native.postMessage({ type: "draft", value }),
  act: value => native.postMessage({ type: "act", value: JSON.stringify(value) }),
});

Object.assign(window, {
  speakeasyFrame: {
    theme(next: Theme) {
      theme = next;
      sendTheme();
    },
    send: (message: FrameMessage) => host.send(message),
  },
});
