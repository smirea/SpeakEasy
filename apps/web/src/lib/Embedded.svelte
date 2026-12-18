<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let {
    src,
    title,
    height = 240,
    page = false,
    onDraft,
  }: {
    src: string;
    title: string;
    height?: number;
    page?: boolean;
    onDraft?: (text: string) => void;
  } = $props();

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;
  function connect(frame: HTMLIFrameElement) {
    let port: MessagePort | undefined;
    const root = document.documentElement;

    function theme() {
      const style = getComputedStyle(root);
      const variables: Record<string, string> = {};
      for (const key of ["surface", "ink", "line", "soft", "accent", "accent-soft", "danger", "mono", "font", "muted"]) {
        variables[key] = style.getPropertyValue("--" + key);
      }
      // Legacy documents use muted for a background and muted-foreground for text.
      const dark = style.colorScheme === "dark";
      port?.postMessage({
        dark,
        page,
        position,
        variables: {
          ...variables,
          background: variables.surface,
          foreground: variables.ink,
          "muted-foreground": variables.muted,
          muted: variables.soft,
          border: variables.line,
          primary: variables.accent,
          "primary-foreground": variables.surface,
          "font-sans": variables.font,
          "font-mono": variables.mono,
          radius: "8px",
          "chart-1": variables.accent,
          "chart-2": "#818cf8",
          "chart-3": "#e49b37",
          "chart-4": variables.danger,
          "chart-5": "#38a5df",
          "chart-6": "#b678cf",
        },
      });
    }

    function ready(event: MessageEvent) {
      if (
        port ||
        event.source !== frame.contentWindow ||
        event.origin !== "null" ||
        event.data !== "speakeasy.ready" ||
        !event.ports[0]
      )
        return;
      port = event.ports[0];
      port.onmessage = ({ data }) => {
        const { type, value } = data ?? {};
        if (type === "scroll" && page && Number.isFinite(value)) {
          position = Math.max(0, value);
        } else if (type === "height" && !page && Number.isFinite(value)) {
          frame.style.height = Math.min(900, Math.max(80, Math.ceil(value))) + 2 + "px";
        } else if (
          type === "draft" &&
          typeof value === "string" &&
          value.length <= 4000 &&
          value.trim() &&
          document.activeElement === frame &&
          navigator.userActivation?.isActive
        ) {
          onDraft?.(value);
        }
      };
      theme();
    }

    const observer = new MutationObserver(theme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    window.addEventListener("message", ready);
    return {
      destroy() {
        port?.close();
        observer.disconnect();
        window.removeEventListener("message", ready);
      },
    };
  }
</script>

{#key src}
  <iframe use:connect {src} {title} sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"
    {@attach feedback(undefined, () => ({ page }))}
    class:page style:height={page ? "100%" : height + "px"}></iframe>
{/key}

<style>
  iframe { display: block; width: 100%; border: 0; }
  iframe:not(.page) { min-height: 80px; max-height: 900px; border: 1px solid var(--line); border-radius: 10px; }
</style>
