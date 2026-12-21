import { defineStrip } from "./strip.ts";

defineStrip();

const root = document.documentElement;
const colors = [
  "surface", "side", "soft", "hover", "line", "edge", "ink", "dim", "muted", "agent-name",
  "accent", "accent-strong", "accent-soft", "accent-ink", "danger", "warn", "warning-bg",
];

const stylesheet = document.createElement("link");
stylesheet.rel = "stylesheet";
stylesheet.href = "/theme.css";
const loaded = new Promise<void>((resolve, reject) => {
  stylesheet.onload = () => resolve();
  stylesheet.onerror = reject;
});
document.head.append(stylesheet);

const config = document.createElement("style");
config.type = "text/tailwindcss";
config.textContent = `
  @custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));
  @theme inline {
    ${colors.map(name => `--color-${name}: var(--${name});`).join("\n")}
    --font-sans: var(--font);
    --font-display: var(--display);
    --font-mono: var(--mono);
    --shadow-panel: var(--shadow);
  }
`;
document.head.append(config);
await Promise.all([loaded, import("@tailwindcss/browser")]);
for (const strip of document.querySelectorAll("speakeasy-strip")) {
  (strip as HTMLElement & { refresh?: () => void }).refresh?.();
}

// An import may beat the first message from the app, especially on a warm cache.
if (parent !== window && !root.dataset.speakeasyTheme) {
  await new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("themechange", done);
      resolve();
    };
    const timer = setTimeout(done, 1500);
    window.addEventListener("themechange", done, { once: true });
  });
}

export function token(name: string) {
  return getComputedStyle(root).getPropertyValue("--" + name).trim();
}

export const theme = {
  get id() { return root.dataset.speakeasyTheme ?? "velvet"; },
  get dark() { return getComputedStyle(root).colorScheme === "dark"; },
};
for (const name of [...colors, "font", "display", "mono", "shadow", "border-shadow", "ease-out-fast", "ease-settle"]) {
  Object.defineProperty(theme, name, { get: () => token(name), enumerable: true });
}
