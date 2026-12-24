import { maxText, type FrameAct, type FrameMessage } from "@repo/shared";

/** What an agent's HTML may ask of the app around it. The HTML can only supply the values. */
export type FrameHost = {
  frame: HTMLIFrameElement;
  /** The isolated origin the frame is served from. */
  origin: string;
  /** Whether it is part of a page, whose origin first asks who holds it. */
  page: boolean;
  /** It is the whole page, so it fills the space and scrolls itself. Otherwise it is as tall as its content. */
  fill: boolean;
  /** The frame is running and `send` reaches it. */
  ready: () => void;
  scroll: (position: number) => void;
  height: (value: number) => void;
  draft: (text: string) => void;
  act: (value: FrameAct) => void;
};

/** Connects the app to a sandboxed frame. The web app hosts one per iframe and the iOS app one per web view. */
export function hostFrame(host: FrameHost) {
  const { frame, origin, page, fill } = host;
  let port: MessagePort | undefined;
  // Only a tap inside this frame acts for the person. A script can't write a draft or vote on its own.
  const tapped = () => document.activeElement === frame && !!navigator.userActivation?.isActive;

  function receive({ data }: MessageEvent) {
    const { type, value } = data ?? {};
    if (type === "scroll" && fill && Number.isFinite(value)) host.scroll(Math.max(0, value));
    else if (type === "height" && !fill && Number.isFinite(value)) host.height(Math.min(6000, Math.max(24, Math.ceil(value))));
    else if (type === "draft" && typeof value === "string" && value.length <= maxText && value.trim() && tapped()) host.draft(value);
    else if (type === "act" && value && tapped()) host.act(value);
  }
  function ready(event: MessageEvent) {
    if (port || event.source !== frame.contentWindow || event.origin !== origin || !event.ports[0]) return;
    if (page && event.data === "speakeasy.load") {
      event.ports[0].postMessage("render");
      event.ports[0].close();
      return;
    }
    if (event.data !== "speakeasy.ready") return;
    port = event.ports[0];
    port.onmessage = receive;
    host.ready();
  }
  window.addEventListener("message", ready);
  return {
    send(message: FrameMessage | FrameTheme) {
      port?.postMessage(message);
    },
    get connected() {
      return !!port;
    },
    destroy() {
      port?.close();
      window.removeEventListener("message", ready);
    },
  };
}

/** Every color, font and curve the blocks and an agent's own styles can read. */
export const frameTokens = [
  "surface", "side", "soft", "hover", "line", "edge", "ink", "dim", "muted", "agent-name", "accent", "accent-strong", "accent-soft", "accent-ink", "photo-accent", "photo-accent-ink", "danger", "warn",
  "warning-bg", "series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "font", "display", "mono", "shadow", "ease-out-fast", "ease-settle",
] as const;
export type FrameTheme = ReturnType<typeof frameTheme>;
export function frameTheme({ read, gutters, ...rest }: {
  theme: string | undefined;
  dark: boolean;
  fill: boolean;
  position: number;
  /** How far the content stays from the sides of its frame, which spans the pane. Strips scroll through them. */
  gutters: Record<string, string>;
  read: (name: string) => string;
}) {
  return { type: "theme" as const, ...rest, variables: { ...Object.fromEntries(frameTokens.map(name => [name, read(name)])), ...gutters } };
}
