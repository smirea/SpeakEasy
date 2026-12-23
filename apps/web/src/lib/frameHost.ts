import { maxText } from "@repo/shared";

/** What a card or artifact may ask of the app around it. Its own HTML can only supply the values. */
export type FrameHost = {
  frame: HTMLIFrameElement;
  /** The isolated origin the frame is served from. */
  origin: string;
  /** Whether the frame is an artifact, which fills its space and scrolls itself, instead of a card. */
  page: boolean;
  /** The frame is running and `send` reaches it. */
  ready: () => void;
  scroll: (position: number) => void;
  height: (value: number) => void;
  draft: (text: string) => void;
  /** Answers with the person looking at an artifact. */
  viewer: (reply: MessagePort) => void;
  trip: (value: { op?: string; [field: string]: unknown }) => void;
};

/** Connects the app to a sandboxed frame. The web app hosts one per iframe and the iOS app one per web view. */
export function hostFrame(host: FrameHost) {
  const { frame, origin, page } = host;
  let port: MessagePort | undefined;
  // Only a tap inside this frame acts for the person. A script can't write a draft, vote or change units on its own.
  const tapped = () => document.activeElement === frame && !!navigator.userActivation?.isActive;

  function receive({ data, ports: [reply] }: MessageEvent) {
    const { type, value } = data ?? {};
    if (type === "storage" && value?.op === "user" && reply) host.viewer(reply);
    else if (type === "scroll" && page && Number.isFinite(value)) host.scroll(Math.max(0, value));
    else if (type === "height" && !page && Number.isFinite(value)) host.height(Math.min(2000, Math.max(48, Math.ceil(value))));
    else if (type === "draft" && typeof value === "string" && value.length <= maxText && value.trim() && tapped()) host.draft(value);
    else if (type === "trip" && value && tapped()) host.trip(value);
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
    send(message: unknown) {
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

/** The variables a frame's styles read, from the theme's own colors and fonts. */
export function frameTheme(options: {
  theme: string | undefined;
  dark: boolean;
  page: boolean;
  position: number;
  /** How far a card's content stays from the sides of its frame, which spans the conversation. Strips scroll through them. */
  gutters: Record<string, string>;
  read: (name: string) => string;
}) {
  const { read, gutters, ...rest } = options;
  const variables = Object.fromEntries(
    ["surface", "ink", "line", "soft", "accent", "accent-soft", "danger", "mono", "font"].map(name => [name, read(name)]),
  );
  return {
    ...rest,
    variables: {
      ...variables,
      background: variables.surface,
      foreground: variables.ink,
      "muted-foreground": read("muted"),
      border: variables.line,
      primary: variables.accent,
      "primary-foreground": read("accent-ink") || variables.surface,
      "font-sans": variables.font,
      "font-mono": variables.mono,
      radius: "8px",
      ...gutters,
      "chart-1": variables.accent,
      "chart-2": "#818cf8",
      "chart-3": "#e49b37",
      "chart-4": variables.danger,
      "chart-5": "#38a5df",
      "chart-6": "#b678cf",
    },
  };
}
