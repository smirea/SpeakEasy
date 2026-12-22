<script module lang="ts">
  import { SvelteSet } from "svelte/reactivity";
  import { onForget } from "./api.ts";
  import { isMobileViewport } from "./cache.ts";

  const avatarThumbnails = new Map<string, Promise<string | null>>();
  const avatarLimit = 200;

  // Global hard cap on live inline card iframes across inactive keep-alive channels/workspaces.
  // Evicted inactive cards hold their cached height in a placeholder so layout never jumps.
  const liveCardKeys = new SvelteSet<string>();
  const cardRecency: string[] = [];
  const activeCardRefs = new Map<string, number>();

  function pruneCardFrames(protectedKey?: string) {
    const limit = isMobileViewport() ? 2 : 6;
    while (liveCardKeys.size > limit) {
      const victim = cardRecency.find(candidate => candidate !== protectedKey && (activeCardRefs.get(candidate) ?? 0) === 0);
      if (victim === undefined) break;
      liveCardKeys.delete(victim);
      const pos = cardRecency.indexOf(victim);
      if (pos >= 0) cardRecency.splice(pos, 1);
    }
  }

  function retainCardFrame(key: string) {
    liveCardKeys.add(key);
    const idx = cardRecency.indexOf(key);
    if (idx >= 0) cardRecency.splice(idx, 1);
    cardRecency.push(key);
    pruneCardFrames(key);
  }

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

  function sharedThumbnail(url: string) {
    let picture = avatarThumbnails.get(url);
    if (picture) {
      avatarThumbnails.delete(url);
      avatarThumbnails.set(url, picture);
      return picture;
    }
    picture = thumbnail(url).catch(() => {
      avatarThumbnails.delete(url);
      return null;
    });
    avatarThumbnails.set(url, picture);
    while (avatarThumbnails.size > avatarLimit) {
      const oldest = avatarThumbnails.keys().next().value;
      if (oldest === undefined) break;
      avatarThumbnails.delete(oldest);
    }
    return picture;
  }

  onForget(() => {
    avatarThumbnails.clear();
    liveCardKeys.clear();
    cardRecency.length = 0;
    activeCardRefs.clear();
  });
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { artifactOrigin, cardOrigin, errorText } from "./api.ts";
  import { useActive } from "./activity.svelte.ts";
  import { avatarFallback } from "./avatar.ts";
  import { getCachedCardHeight, setCachedCardHeight } from "./cache.ts";
  import type { Room } from "./room.svelte.ts";
  import type { Member, Rates, Trip } from "@repo/shared";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  let {
    fileKey,
    title,
    height = 240,
    active = true,
    artifact,
    room,
    focus,
    onDraft,
  }: {
    fileKey: string;
    title: string;
    height?: number;
    active?: boolean;
    artifact?: { room: Room; id: string; version: number };
    /** A card's workspace. A page brings its own in `artifact`. */
    room?: Room;
    /** The list item to scroll to and highlight. */
    focus?: { list: string; key: string };
    onDraft?: (text: string) => void;
  } = $props();
  const scopeActive = useActive();
  const isActive = $derived(scopeActive() && active);
  const page = $derived(!!artifact);
  const origin = $derived(page ? artifactOrigin : cardOrigin);
  // Frame responses are immutable. Refresh headers and bootstrap code on deploy.
  const src = $derived(`${origin}/api/page/${fileKey}?v=${__BUILD__}`);
  let measured = $state<number | undefined>(untrack(() => (artifact ? undefined : getCachedCardHeight(fileKey))));

  $effect(() => {
    if (page || !isActive) return;
    const key = fileKey;
    activeCardRefs.set(key, (activeCardRefs.get(key) ?? 0) + 1);
    // Eviction reads and changes the shared set. Tracking it would rerun every card's effect in a loop.
    untrack(() => retainCardFrame(key));
    return () => {
      const next = (activeCardRefs.get(key) ?? 1) - 1;
      if (next <= 0) {
        activeCardRefs.delete(key);
        pruneCardFrames();
      } else activeCardRefs.set(key, next);
    };
  });
  const renderFrame = $derived(page || isActive || liveCardKeys.has(fileKey));

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;

  function connect(frame: HTMLIFrameElement) {
    const currentKey = fileKey;
    measured = artifact ? undefined : getCachedCardHeight(currentKey);
    let port: MessagePort | undefined;
    let destroyed = false;
    let themeDirty = false;
    let lastGutters: Record<string, string> = {};
    let sentOnce = false;
    let lastTrip: Trip | undefined;
    let lastCurrency: string | undefined;
    let lastDistance: string | undefined;
    let lastTemperature: string | undefined;
    let lastRates: Rates["rates"] | null | undefined;
    let lastMembers: Member[] | undefined;

    const root = document.documentElement;
    // Bind the frame to the version we mounted. Authored HTML can only supply the operation.
    const target = artifact;
    const space = target?.room ?? room;
    let snapshot = 0;

    async function user({ id, name, avatar }: Member) {
      if (!avatar || !space) return { id, name, avatar: null };
      return { id, name, avatar: await sharedThumbnail(space.fileUrl(avatar)) };
    }

    async function viewer(reply: MessagePort) {
      try {
        if (!target) return reply.postMessage({ error: "The viewer is only available in HTML artifacts." });
        const result = await user(target.room.me);
        if (!destroyed) reply.postMessage({ result });
      } catch (error) {
        if (!destroyed) reply.postMessage({ error: errorText(error) });
      } finally {
        reply.close();
      }
    }

    // Everything the list, price, and unit elements draw from. They never fetch.
    async function lists(force = false) {
      const trip = space?.trip;
      const currency = space?.currency;
      const distance = space?.distance;
      const temperature = space?.temperature;
      const rates = space?.rates?.rates ?? null;
      const members = space?.members ?? [];
      if (!port || !isActive) return;
      if (
        !force &&
        sentOnce &&
        trip === lastTrip &&
        currency === lastCurrency &&
        distance === lastDistance &&
        temperature === lastTemperature &&
        rates === lastRates &&
        members === lastMembers
      ) {
        return;
      }
      sentOnce = true;
      lastTrip = trip;
      lastCurrency = currency;
      lastDistance = distance;
      lastTemperature = temperature;
      lastRates = rates;
      lastMembers = members;
      const turn = ++snapshot;
      if (!space) return port.postMessage({ type: "trip", value: null });
      const people = trip ? await Promise.all(members.map(async member => ({ ...(await user(member)), ...avatarFallback(member) }))) : [];
      if (destroyed || turn !== snapshot) return;
      port.postMessage({
        type: "trip",
        value: {
          me: space.user,
          currency,
          distance,
          temperature,
          rates,
          trip: !!trip,
          members: Object.fromEntries(people.map(person => [person.id, person])),
          lists: trip?.lists ?? [],
        },
      });
    }
    // Only a tap inside this frame acts for the person. A script can't vote or change currency on its own.
    const tapped = () => document.activeElement === frame && !!navigator.userActivation?.isActive;

    // A card spans the pane. Its content keeps these gutters, and strips scroll through them.
    function gutters(): Record<string, string> {
      if (page) return {};
      const style = getComputedStyle(frame);
      return {
        "gutter-start": style.getPropertyValue("--gutter-start"),
        "gutter-end": style.getPropertyValue("--gutter-end"),
      };
    }

    function theme() {
      if (!port) return;
      if (!isActive) {
        themeDirty = true;
        return;
      }
      themeDirty = false;
      lastGutters = gutters();
      const style = getComputedStyle(root);
      const variables: Record<string, string> = {};
      for (const key of ["surface", "ink", "line", "soft", "accent", "accent-soft", "danger", "mono", "font"]) {
        variables[key] = style.getPropertyValue("--" + key);
      }
      const dark = style.colorScheme === "dark";
      port.postMessage({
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
          ...lastGutters,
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
        if (type === "storage" && value?.op === "user" && reply) {
          void viewer(reply);
        } else if (type === "scroll" && page && Number.isFinite(value)) {
          position = Math.max(0, value);
        } else if (type === "height" && !page && Number.isFinite(value)) {
          const next = Math.min(2000, Math.max(48, Math.ceil(value)));
          measured = next;
          setCachedCardHeight(currentKey, next);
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
              if (!done) void lists(true);
            });
          } else if (value?.op === "currency" && typeof value.value === "string") {
            // A refused change redraws the picker from what is saved.
            space.updatePreferences({ currency: value.value }).catch(error => {
              space.report(error);
              void lists(true);
            });
          } else if (value?.op === "distance" && (value.value === "" || value.value === "mi" || value.value === "km")) {
            space.updatePreferences({ distance: value.value }).catch(error => {
              space.report(error);
              void lists(true);
            });
          } else if (value?.op === "temperature" && (value.value === "" || value.value === "F" || value.value === "C")) {
            space.updatePreferences({ temperature: value.value }).catch(error => {
              space.report(error);
              void lists(true);
            });
          }
        }
      };
      theme();
      void lists(true);
      if (focus) port.postMessage({ type: "focus", value: focus });
    }
    $effect(() => {
      void space?.trip;
      void space?.currency;
      void space?.distance;
      void space?.temperature;
      void space?.rates?.rates;
      void space?.members;
      if (isActive) {
        if (themeDirty) theme();
        void lists(false);
      }
    });
    $effect(() => {
      if (isActive && focus) port?.postMessage({ type: "focus", value: focus });
    });

    const observer = new MutationObserver(theme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    // Gutters change with the phone layout and when reply lines appear. Both resize the message around the frame.
    const resized = new ResizeObserver(() => {
      if (JSON.stringify(gutters()) !== JSON.stringify(lastGutters)) theme();
    });
    const visual = frame.closest(".visual");
    if (visual) resized.observe(visual);
    window.addEventListener("message", ready);
    return {
      destroy() {
        destroyed = true;
        port?.close();
        observer.disconnect();
        resized.disconnect();
        window.removeEventListener("message", ready);
      },
    };
  }
</script>

{#if renderFrame}
  {#key src}
    <iframe use:connect {src} {title} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"
      {@attach feedback(undefined, () => ({ page }))}
      class:page style:height={page ? "100%" : (measured ?? height) + "px"}></iframe>
  {/key}
{:else}
  <div class="card-placeholder" style:height={(measured ?? height) + "px"} aria-hidden="true"></div>
{/if}

<style>
  iframe, .card-placeholder { display: block; width: 100%; border: 0; background: transparent; color-scheme: inherit; }
  iframe:not(.page), .card-placeholder { min-height: 48px; max-height: min(72dvh, 840px); }
</style>
