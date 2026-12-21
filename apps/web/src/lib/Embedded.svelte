<script lang="ts">
  import { artifactOrigin, cardOrigin, errorText, request } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import type { Member } from "@repo/shared";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let {
    fileKey,
    title,
    height = 240,
    artifact,
    room,
    focus,
    onDraft,
  }: {
    fileKey: string;
    title: string;
    height?: number;
    artifact?: { room: Room; id: string; version: number };
    /** A card's workspace. A page brings its own in `artifact`. */
    room?: Room;
    /** The list item to scroll to and highlight. */
    focus?: { list: string; key: string };
    onDraft?: (text: string) => void;
  } = $props();
  const page = $derived(!!artifact);
  const origin = $derived(page ? artifactOrigin : cardOrigin);
  // Frame responses are immutable. Refresh headers and bootstrap code on deploy.
  const src = $derived(`${origin}/api/page/${fileKey}?v=${__BUILD__}`);
  let measured = $state<number>();

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;
  // The isolated frame has no app cookies. Give it a small image, never a private file URL.
  async function thumbnail(url: string) {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    canvas.getContext("2d")!.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 64, 64);
    return canvas.toDataURL("image/webp", 0.85);
  }

  function connect(frame: HTMLIFrameElement) {
    measured = undefined;
    let port: MessagePort | undefined;
    let destroyed = false;
    const root = document.documentElement;
    // Bind the frame to the version we mounted. Authored HTML can only supply the operation.
    const target = artifact;
    const space = target?.room ?? room;
    let pending = Promise.resolve();
    let snapshot = 0;
    const avatars = new Map<string, Promise<string | null>>();
    const shared = new Set<string>();

    async function user({ id, name, avatar }: Member) {
      if (!avatar || !space) return { id, name, avatar: null };
      let picture = avatars.get(avatar);
      if (!picture) {
        picture = thumbnail(space.fileUrl(avatar)).catch(() => {
          avatars.delete(avatar);
          return null;
        });
        avatars.set(avatar, picture);
      }
      return { id, name, avatar: await picture };
    }

    function changed(scope?: string) {
      if (destroyed) return;
      if (scope === undefined || scope === target?.id) port?.postMessage({ type: "change", all: scope === undefined });
      else if (shared.has(scope)) port?.postMessage({ type: "change", shared: scope.slice("shared:".length) });
    }

    async function storage(operation: { op?: string }, reply: MessagePort) {
      try {
        if (destroyed) return;
        if (!target) return reply.postMessage({ error: "Storage is only available in HTML artifacts." });
        const { room, id, version } = target;
        if (operation?.op === "user") {
          const result = await user(room.me);
          if (!destroyed) reply.postMessage({ result });
          return;
        }
        const url = room.base + "/artifact-data";
        const body = { id, version, operation };
        if (operation?.op === "entries") {
          const rows = await request<{ key: string; member: string; value: unknown }[]>(url, body);
          if (destroyed) return;
          const result = await Promise.all(rows.map(async ({ key, member, value }) =>
            ({ key, user: await user(room.member(member)), value })));
          if (!destroyed) reply.postMessage({ result });
          return;
        }
        const result = await request(url, body);
        if (!destroyed) reply.postMessage({ result });
      } catch (error) {
        if (!destroyed) reply.postMessage({ error: errorText(error) });
      } finally {
        reply.close();
      }
    }

    // Everything the list and price elements draw from. They never fetch.
    async function lists() {
      const trip = space?.trip;
      const currency = space?.currency;
      const rates = space?.rates?.rates ?? null;
      const members = space?.members ?? [];
      const turn = ++snapshot;
      if (!space || !trip) return port?.postMessage({ type: "trip", value: null });
      const people = await Promise.all(members.map(user));
      if (turn !== snapshot) return;
      port?.postMessage({
        type: "trip",
        value: { me: space.user, currency, rates, members: Object.fromEntries(people.map(person => [person.id, person])), lists: trip.lists },
      });
    }
    // Only a tap inside this frame acts for the person. A script can't vote or open a tab on its own.
    const tapped = () => document.activeElement === frame && !!navigator.userActivation?.isActive;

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
          "primary-foreground": style.getPropertyValue("--accent-ink") || variables.surface,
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
          if (value?.op === "user") void storage(value, reply);
          // Keep rapid edits in input order even if the network would reorder writes.
          else pending = pending.then(() => storage(value, reply));
        } else if (type === "subscribe" && target && typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
          shared.add("shared:" + value);
        } else if (type === "scroll" && page && Number.isFinite(value)) {
          position = Math.max(0, value);
        } else if (type === "height" && !page && Number.isFinite(value)) {
          measured = Math.min(2000, Math.max(48, Math.ceil(value)));
        } else if (
          type === "draft" &&
          typeof value === "string" &&
          value.length <= 4000 &&
          value.trim() &&
          document.activeElement === frame &&
          navigator.userActivation?.isActive
        ) {
          onDraft?.(value);
        } else if (type === "trip" && space && tapped()) {
          if (value?.op === "vote") {
            const add = { ...value.item, source: target?.id };
            // A refused vote redraws the buttons from what is saved.
            void space.updateLists([{ op: "vote", level: value.level, add }]).then(done => {
              if (!done) void lists();
            });
          } else if (value?.op === "currency" && typeof value.value === "string") {
            // A refused change redraws the picker from what is saved.
            space.updatePreferences({ currency: value.value }).catch(error => {
              space.report(error);
              void lists();
            });
          }
        } else if (type === "open" && typeof value === "string" && /^https?:\/\//i.test(value) && tapped()) {
          window.open(value, "_blank", "noopener,noreferrer");
        }
      };
      theme();
      void lists();
      if (focus) port.postMessage({ type: "focus", value: focus });
    }
    $effect(() => void lists());
    $effect(() => {
      if (focus) port?.postMessage({ type: "focus", value: focus });
    });

    const observer = new MutationObserver(theme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    window.addEventListener("message", ready);
    target?.room.artifactChanges.add(changed);
    return {
      destroy() {
        destroyed = true;
        target?.room.artifactChanges.delete(changed);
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
    class:page style:height={page ? "100%" : (measured ?? height) + "px"}></iframe>
{/key}

<style>
  iframe { display: block; width: 100%; border: 0; background: transparent; color-scheme: inherit; }
  iframe:not(.page) { min-height: 48px; max-height: min(72dvh, 840px); }
</style>
