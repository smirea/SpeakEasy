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
  import { getCachedCardHeight, setCachedCardHeight } from "./cache.ts";
  import { savedPage } from "./offline.ts";
  import type { Room } from "./room.svelte.ts";
  import { frameTheme, hostFrame } from "./frameHost.ts";
  import { avatarFallback, frameTrip, type Member, type Preferences, type Rates, type Trip } from "@repo/shared";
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

  const owner = $derived(artifact?.room ?? room);
  // What this browser kept, shown until the connection is back. A frame that already runs stays as it is.
  let saved = $state.raw<{ key: string; html?: string }>();
  let running = "";
  $effect(() => {
    const key = fileKey;
    if (!owner?.disconnected || !renderFrame) return void (saved = undefined);
    if (running === key) return;
    void savedPage(owner.space.id, key, page).catch(() => undefined).then(html => {
      if (key === fileKey && owner?.disconnected && running !== key) saved = { key, html };
    });
  });
  const copy = $derived(saved?.key === fileKey ? saved : undefined);

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;

  function connect(frame: HTMLIFrameElement) {
    const currentKey = fileKey;
    measured = artifact ? undefined : getCachedCardHeight(currentKey);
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
      if (!host.connected || !isActive) return;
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
      if (!space) return host.send({ type: "trip", value: null });
      const people = trip ? await Promise.all(members.map(async member => ({ ...(await user(member)), ...avatarFallback(member) }))) : [];
      if (destroyed || turn !== snapshot) return;
      host.send({
        type: "trip",
        value: {
          me: space.user,
          currency,
          distance,
          temperature,
          rates,
          trip: !!trip,
          members: Object.fromEntries(people.map(person => [person.id, person])),
          ...(trip && frameTrip(trip)),
        },
      });
    }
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
      if (!host.connected) return;
      if (!isActive) {
        themeDirty = true;
        return;
      }
      themeDirty = false;
      lastGutters = gutters();
      const style = getComputedStyle(root);
      host.send(frameTheme({
        theme: root.dataset.theme,
        dark: style.colorScheme === "dark",
        page,
        position,
        gutters: lastGutters,
        read: name => style.getPropertyValue("--" + name),
      }));
    }

    // A refused change redraws the frame's controls from what is saved.
    function prefer(changes: Partial<Preferences>) {
      space?.updatePreferences(changes).catch(error => {
        space.report(error);
        void lists(true);
      });
    }
    const host = hostFrame({
      frame,
      // A saved copy is sandboxed without an origin, so it can't reach anything of this app.
      origin: copy ? "null" : origin,
      page,
      ready() {
        running = currentKey;
        theme();
        void lists(true);
        if (focus) host.send({ type: "focus", value: focus });
      },
      viewer: reply => void viewer(reply),
      scroll: value => (position = value),
      height(value) {
        measured = value;
        setCachedCardHeight(currentKey, value);
      },
      draft: value => onDraft?.(value),
      trip(value) {
        if (!space) return;
        if (value.op === "vote") {
          const add = { ...(value.item as object), source: target?.id };
          void space.updateLists([{ op: "vote", level: value.level, add }]).then(done => {
            if (!done) void lists(true);
          });
        } else if (value.op === "currency" && typeof value.value === "string") prefer({ currency: value.value });
        else if (value.op === "distance" && (value.value === "" || value.value === "mi" || value.value === "km"))
          prefer({ distance: value.value });
        else if (value.op === "temperature" && (value.value === "" || value.value === "F" || value.value === "C"))
          prefer({ temperature: value.value });
      },
    });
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
      if (isActive && focus) host.send({ type: "focus", value: focus });
    });

    const observer = new MutationObserver(theme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    // Gutters change with the phone layout and when reply lines appear. Both resize the message around the frame.
    const resized = new ResizeObserver(() => {
      if (JSON.stringify(gutters()) !== JSON.stringify(lastGutters)) theme();
    });
    const visual = frame.closest(".visual");
    if (visual) resized.observe(visual);
    return {
      destroy() {
        destroyed = true;
        if (running === currentKey) running = "";
        host.destroy();
        observer.disconnect();
        resized.disconnect();
      },
    };
  }
</script>

{#if copy && !copy.html}
  <div class="unsaved" class:page>This isn’t saved here. It opens once you’re back online.</div>
{:else if copy}
  <iframe use:connect srcdoc={copy.html} {title} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"
    {@attach feedback(undefined, () => ({ page, saved: true }))}
    class:page style:height={page ? "100%" : (measured ?? height) + "px"}></iframe>
{:else if renderFrame}
  {#key src}
    <iframe use:connect {src} {title} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"
      {@attach feedback(undefined, () => ({ page }))}
      class:page style:height={page ? "100%" : (measured ?? height) + "px"}></iframe>
  {/key}
{:else}
  <div class="card-placeholder" style:height={(measured ?? height) + "px"} aria-hidden="true"></div>
{/if}

<style>
  .unsaved { padding:10px 0; color:var(--muted); font-size:13px; }
  .unsaved.page { padding:28px; text-align:center; }
  iframe, .card-placeholder { display: block; width: 100%; border: 0; background: transparent; color-scheme: inherit; }
  iframe:not(.page), .card-placeholder { min-height: 48px; max-height: min(72dvh, 840px); }
</style>
