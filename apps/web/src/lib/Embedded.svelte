<script lang="ts">
  import { artifactOrigin, cardOrigin, errorText, request } from "./api.ts";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let {
    fileKey,
    title,
    height = 240,
    artifact,
    onDraft,
  }: {
    fileKey: string;
    title: string;
    height?: number;
    artifact?: { base: string; id: string; version: number };
    onDraft?: (text: string) => void;
  } = $props();
  const page = $derived(!!artifact);
  const origin = $derived(page ? artifactOrigin : cardOrigin);
  // Frame responses are immutable. Refresh headers and bootstrap code on deploy.
  const src = $derived(`${origin}/api/page/${fileKey}?v=${__BUILD__}`);

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;
  function connect(frame: HTMLIFrameElement) {
    let port: MessagePort | undefined;
    const root = document.documentElement;
    // Bind the frame to the version we mounted. Authored HTML can only supply the operation.
    const target = artifact;
    let pending = Promise.resolve();

    async function storage(operation: unknown, reply: MessagePort) {
      try {
        if (!target) return reply.postMessage({ error: "Storage is only available in HTML artifacts." });
        const { base, id, version } = target;
        const result = await request(base + "/artifact-data", { id, version, operation });
        reply.postMessage({ result });
      } catch (error) {
        reply.postMessage({ error: errorText(error) });
      } finally {
        reply.close();
      }
    }

    function theme() {
      const style = getComputedStyle(root);
      const variables: Record<string, string> = {};
      for (const key of ["surface", "ink", "line", "soft", "accent", "accent-soft", "danger", "mono", "font"]) {
        variables[key] = style.getPropertyValue("--" + key);
      }
      const dark = style.colorScheme === "dark";
      port?.postMessage({
        theme: root.dataset.theme,
        dark,
        page,
        position,
        variables: {
          ...variables,
          background: variables.surface,
          foreground: variables.ink,
          "muted-foreground": style.getPropertyValue("--muted"),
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
        event.origin !== origin ||
        !event.ports[0]
      )
        return;
      if (target && event.data === "speakeasy.load") {
        event.ports[0].postMessage("render");
        event.ports[0].close();
        return;
      }
      if (event.data !== "speakeasy.ready") return;
      port = event.ports[0];
      port.onmessage = ({ data, ports: [reply] }) => {
        const { type, value } = data ?? {};
        if (type === "storage" && reply) {
          // Keep rapid edits in input order even if the network would reorder writes.
          pending = pending.then(() => storage(value, reply));
        } else if (type === "scroll" && page && Number.isFinite(value)) {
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
