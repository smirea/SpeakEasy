<script lang="ts">
  import { tick } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { celebrate } from "@whimsical-icons/lucide-svelte/runtime";
  import { Check, Copy } from "@whimsical-icons/lucide-svelte";
  import type { Message } from "@repo/shared";
  import { useActive } from "./activity.svelte.ts";
  import { time } from "./api.ts";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    message,
    compact = false,
  }: {
    room: Room;
    message: Message;
    compact?: boolean;
  } = $props();

  const isActive = useActive();
  let anchor = $state<HTMLAnchorElement>();
  let tip = $state<HTMLDivElement>();
  let copyButton = $state<HTMLButtonElement>();
  let open = $state(false);
  let copied = $state(false);
  let pos = $state({ left: 0, top: 0, below: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let lastPointerType = "";

  const href = $derived(room.messagePath(message));
  const fullUrl = $derived(href ? location.origin + href : "");
  const displayLink = $derived(fullUrl.replace(/^https?:\/\//, ""));
  const label = $derived(compact ? time(message.at).replace(/[\s\u202f]*[AP]\.?M\.?$/i, "") : time(message.at));
  const fullTime = $derived(new Date(message.at).toLocaleString());

  function clearTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function place() {
    if (!anchor || !tip) return;
    const rect = anchor.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const gap = 7;
    const below = rect.top < height + gap + 12 && window.innerHeight - rect.bottom > rect.top;
    const top = below
      ? Math.min(window.innerHeight - height - 8, rect.bottom + gap)
      : Math.max(8, rect.top - height - gap);
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    pos = { left, top, below };
  }

  async function showNow() {
    clearTimer();
    if (!href) return;
    if (!open) {
      open = true;
      await tick();
    }
    if (!open || !tip) return;
    try {
      if (tip.showPopover && !tip.matches(":popover-open")) tip.showPopover();
    } catch {}
    place();
  }

  function hideNow() {
    clearTimer();
    if (!open) return;
    try {
      if (tip?.hidePopover && tip.matches(":popover-open")) tip.hidePopover();
    } catch {}
    open = false;
  }

  function scheduleOpen() {
    if (!href) return;
    clearTimer();
    timer = setTimeout(() => void showNow(), 80);
  }

  function scheduleClose() {
    clearTimer();
    timer = setTimeout(hideNow, 150);
  }

  async function copyLink(button?: HTMLButtonElement) {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      copied = true;
      if (button) celebrate(button);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 1600);
    } catch {
      room.toast("Couldn’t access your clipboard.");
    }
  }

  function handleClick(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (lastPointerType === "touch") {
      lastPointerType = "";
      if (open) hideNow();
      else void showNow();
      return;
    }
    lastPointerType = "";
    void showNow();
    void copyLink(copyButton);
  }

  function handlePointerDown(event: PointerEvent) {
    if (!open) return;
    const target = event.target as Node | null;
    if (target && (anchor?.contains(target) || tip?.contains(target))) return;
    hideNow();
  }

  function handleKey(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      hideNow();
    }
  }

  $effect(() => {
    if (!isActive()) hideNow();
  });
  $effect(() => () => {
    clearTimer();
    clearTimeout(copiedTimer);
  });
</script>

<svelte:document onpointerdown={handlePointerDown} onkeydown={handleKey}/>
<svelte:window onscroll={open ? place : undefined} onresize={open ? place : undefined}/>

{#if href}
  <a
    bind:this={anchor}
    class="timestamp"
    class:compact
    class:open
    {href}
    aria-label={`${fullTime}, copy message link`}
    onpointerdown={e => (lastPointerType = e.pointerType)}
    onpointerenter={e => { if (e.pointerType !== "touch") scheduleOpen(); }}
    onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}
    onfocus={e => { if (e.currentTarget.matches(":focus-visible")) void showNow(); }}
    onblur={e => { if (!tip?.contains(e.relatedTarget as Node | null)) scheduleClose(); }}
    onclick={handleClick}
  >
    <time datetime={new Date(message.at).toISOString()}>{label}</time>
  </a>
  {#if open}
    <div
      bind:this={tip}
      class="tip"
      role="tooltip"
      tabindex="-1"
      popover="manual"
      style:left={pos.left + "px"}
      style:top={pos.top + "px"}
      onpointerenter={clearTimer}
      onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}
      {@attach feedback("MessageTimeTooltip", () => ({ copied }))}
    >
      <div class="when">{fullTime}</div>
      <button
        bind:this={copyButton}
        type="button"
        class="copy-row"
        class:copied
        onclick={() => void copyLink(copyButton)}
      >
        <span class="url truncate">{displayLink}</span>
        <span class="action">
          {#if copied}<Check size={13}/>Copied{:else}<Copy size={13}/>Copy{/if}
        </span>
      </button>
    </div>
  {/if}
{:else}
  <time class="plain" class:compact datetime={new Date(message.at).toISOString()} title={fullTime}>{label}</time>
{/if}

<style>
  .timestamp, .plain {
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
    text-decoration: none;
  }
  .timestamp.compact, .plain.compact {
    font-size: 10px;
  }
  .timestamp:is(:hover, :focus-visible, .open) {
    color: var(--ink);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .tip {
    position: fixed;
    inset: auto;
    margin: 0;
    z-index: 30;
    max-width: min(320px, calc(100vw - 16px));
    padding: 7px 8px;
    border-radius: 11px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow);
    font: 12px/1.4 var(--font);
    text-align: left;
  }
  .when {
    color: var(--muted);
    font-size: 11px;
    padding: 0 4px 5px;
    border-bottom: 1px solid var(--line);
    margin-bottom: 5px;
  }
  .copy-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 4px 6px;
    border-radius: 7px;
    color: var(--dim);
    transition: background-color 115ms, color 115ms;
  }
  .copy-row:hover, .copy-row:focus-visible {
    background: var(--soft);
    color: var(--ink);
  }
  .copy-row.copied {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .url {
    flex: 1;
    min-width: 0;
    font: 11px/1.35 var(--mono);
    color: var(--muted);
  }
  .copy-row.copied .url {
    color: var(--accent);
  }
  .action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: none;
    font-size: 11.5px;
    font-weight: 560;
    color: var(--accent);
  }
  @media (prefers-reduced-motion: no-preference) {
    .tip { animation: appear 130ms var(--ease-out-fast); }
    .copy-row:active { scale: 0.98; transition-duration: 65ms; }
  }
</style>
