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
  import { untrack, type Snippet } from "svelte";
  import { artifactOrigin, cardOrigin } from "./api.ts";
  import { useActive } from "./activity.svelte.ts";
  import { getCachedCardHeight, setCachedCardHeight } from "./cache.ts";
  import { savedPage } from "./offline.ts";
  import type { Room } from "./room.svelte.ts";
  import { frameTheme, hostFrame } from "./frameHost.ts";
  import { findItem, frameTrip, type Artifact, type FrameAct, type Member } from "@repo/shared";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  // An agent's own HTML, in a frame that can't reach the app.
  let {
    fileKey,
    title,
    height = 240,
    active = true,
    room,
    page,
    fill = false,
    email = false,
    fallback,
    onDraft,
  }: {
    fileKey: string;
    title: string;
    height?: number;
    active?: boolean;
    room: Room;
    /** The page it is part of. Without one it is in a message. */
    page?: Artifact;
    /** It is the whole page and scrolls itself. */
    fill?: boolean;
    /** A forwarded HTML email, rendered on its own paper canvas without workspace state or app theme overrides. */
    email?: boolean;
    /** Shown offline when the frame copy was not preloaded. */
    fallback?: Snippet;
    onDraft?: (text: string) => void;
  } = $props();
  const scopeActive = useActive();
  const isActive = $derived(scopeActive() && active);
  const origin = $derived(page ? artifactOrigin : cardOrigin);
  // Frame responses are immutable. Refresh headers and bootstrap code on deploy.
  const src = $derived(`${origin}/api/page/${fileKey}?v=${__BUILD__}`);
  let measured = $state<number | undefined>(untrack(() => (fill ? undefined : getCachedCardHeight(fileKey))));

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
  // Frames of one kind share an origin and can read each other, so none may run beside another workspace's.
  const renderFrame = $derived(room.active && (!!page || isActive || liveCardKeys.has(fileKey)));

  // What this browser kept, shown until the connection is back. A frame that already runs stays as it is.
  let saved = $state.raw<{ key: string; html?: string }>();
  let running = "";
  $effect(() => {
    const key = fileKey;
    if (!room.disconnected || !renderFrame) return void (saved = undefined);
    if (running === key) return;
    void savedPage(room.space.id, key, !!page).catch(() => undefined).then(html => {
      if (key === fileKey && room.disconnected && running !== key) saved = { key, html };
    });
  });
  const copy = $derived(saved?.key === fileKey ? saved : undefined);

  // The component survives a version change. The sandbox itself starts fresh.
  let position = 0;

  function connect(frame: HTMLIFrameElement) {
    const currentKey = fileKey, filling = fill, root = document.documentElement;
    measured = filling ? undefined : getCachedCardHeight(currentKey);
    let destroyed = false, themeDirty = false, turn = 0;
    let lastGutters: Record<string, string> = {}, sent: unknown[] = [];

    const person = async (member: Member): Promise<Member> => ({ ...member, avatar: member.avatar ? ((await sharedThumbnail(room.fileUrl(member.avatar))) ?? undefined) : undefined });
    // Everything live blocks draw from. They never fetch.
    async function state(force = false) {
      if (email) return;
      const now = [room.trip, room.currency, room.distance, room.temperature, room.timeFormat, room.rates?.rates, room.everyone];
      if (!host.connected || !isActive || (!force && sent.length && now.every((value, i) => value === sent[i]))) return;
      sent = now;
      const mine = ++turn, { trip, currency, distance, temperature, timeFormat, rates, user } = room, space = room.space.id;
      const members = await Promise.all(room.everyone.map(person));
      if (destroyed || mine !== turn) return;
      host.send({ type: "state", value: $state.snapshot({ user, space, members, currency, distance, temperature, timeFormat, rates, ...(trip && { trip: frameTrip(trip) }) }) });
    }
    // It spans the pane. Its content keeps these gutters, and strips scroll through them.
    function gutters(): Record<string, string> {
      if (filling) return {};
      const style = getComputedStyle(frame);
      return { "gutter-start": style.getPropertyValue("--gutter-start"), "gutter-end": style.getPropertyValue("--gutter-end") };
    }

    function theme() {
      if (email || !host.connected) return;
      if (!isActive) return void (themeDirty = true);
      themeDirty = false;
      lastGutters = gutters();
      const style = getComputedStyle(root);
      host.send(frameTheme({
        theme: root.dataset.theme, dark: style.colorScheme === "dark", fill: filling, position, gutters: lastGutters,
        read: name => style.getPropertyValue("--" + name),
      }));
    }

    function act(value: FrameAct) {
      if (value.op === "unit") return void room.toggleUnitPreference(value.kind, value.code);
      const item = findItem(room.trip, value.item)?.item;
      if (!item) return;
      if (value.op === "open") room.open(item);
      else if (value.op === "vote") void room.vote(item, value.level);
      else if (value.op === "state") void room.setItemState(item, value.state);
      else if (value.op === "done") void room.setItemDone(item, value.done);
    }
    const host = hostFrame({
      frame,
      // A saved copy is sandboxed without an origin, so it can't reach anything of this app.
      origin: copy ? "null" : origin,
      page: !!page,
      fill: filling,
      ready() {
        running = currentKey;
        theme();
        void state(true);
      },
      scroll: value => (position = value),
      height(value) {
        measured = value;
        setCachedCardHeight(currentKey, value);
      },
      draft: value => onDraft?.(value),
      act,
    });
    $effect(() => {
      if (email) return;
      void [room.trip, room.currency, room.distance, room.temperature, room.timeFormat, room.rates?.rates, room.everyone];
      if (isActive) {
        if (themeDirty) theme();
        void state();
      }
    });

    const observer = email ? undefined : new MutationObserver(theme);
    observer?.observe(root, { attributes: true, attributeFilter: ["data-theme", "style"] });
    // Gutters change with the phone layout and when reply lines appear. Both resize the message around the frame.
    const resized = email ? undefined : new ResizeObserver(() => {
      if (JSON.stringify(gutters()) !== JSON.stringify(lastGutters)) theme();
    });
    const block = email ? null : frame.closest(".block");
    if (block) resized?.observe(block);
    return {
      destroy() {
        destroyed = true;
        if (running === currentKey) running = "";
        host.destroy();
        observer?.disconnect();
        resized?.disconnect();
      },
    };
  }
</script>

{#if copy && !copy.html}
  {#if fallback}
    {@render fallback()}
  {:else}
    <div class="unsaved" class:fill>This isn’t saved here. It opens once you’re back online.</div>
  {/if}
{:else if copy}
  <iframe use:connect srcdoc={copy.html} {title} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"
    {@attach feedback(undefined, () => ({ fill, email, saved: true }))}
    class:fill class:email style:height={fill ? "100%" : (measured ?? height) + "px"}></iframe>
{:else if renderFrame}
  {#key src}
    <iframe use:connect {src} {title} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"
      {@attach feedback(undefined, () => ({ fill, email }))}
      class:fill class:email style:height={fill ? "100%" : (measured ?? height) + "px"}></iframe>
  {/key}
{:else}
  <div class="placeholder" class:email style:height={(measured ?? height) + "px"} aria-hidden="true"></div>
{/if}

<style>
  .unsaved { padding:10px var(--gutter-end,0px) 10px var(--gutter-start,0px); color:var(--muted); font-size:13px; }
  .unsaved.fill { padding:28px; text-align:center; }
  iframe, .placeholder { display:block; width:100%; min-height:24px; border:0; background:transparent; color-scheme:inherit; }
  iframe.email, .placeholder.email { background:#fff; color-scheme:light; }
</style>
