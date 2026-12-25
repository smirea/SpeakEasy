<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Message } from "@repo/shared";
  import { useActive } from "./activity.svelte.ts";
  import { fullDateTime, time } from "./api.ts";
  import CopyLinkRow from "./CopyLinkRow.svelte";
  import { hoverCard } from "./hoverCard.svelte.ts";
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
  let copyRow = $state<CopyLinkRow>();
  let lastPointerType = "";

  const href = $derived(room.messagePath(message));
  const fullUrl = $derived(href ? location.origin + href : "");
  const label = $derived(
    compact
      ? time(message.at, room.timeFormat).replace(/[\s\u202f]*[AP]\.?M\.?$/i, "")
      : time(message.at, room.timeFormat),
  );
  const fullTime = $derived(fullDateTime(message.at, room.timeFormat));

  const hover = hoverCard({
    anchor: () => anchor, card: () => tip, enabled: () => href, openDelay: 80, closeDelay: 150,
  });

  async function handleClick(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (lastPointerType === "touch") {
      lastPointerType = "";
      if (hover.open) hover.hideNow();
      else void hover.showNow();
      return;
    }
    lastPointerType = "";
    await hover.showNow();
    void copyRow?.copy();
  }

  function handlePointerDown(event: PointerEvent) {
    if (!hover.open) return;
    const target = event.target as Node | null;
    if (target && (anchor?.contains(target) || tip?.contains(target))) return;
    hover.hideNow();
  }

  $effect(() => {
    if (!isActive()) hover.hideNow();
  });
</script>

<svelte:document onpointerdown={handlePointerDown} onkeydown={hover.handleKey}/>
<svelte:window onscroll={hover.open ? hover.place : undefined} onresize={hover.open ? hover.place : undefined}/>

{#if href}
  <a
    bind:this={anchor}
    class="timestamp"
    class:compact
    class:open={hover.open}
    {href}
    aria-label={`${fullTime}, copy message link`}
    onpointerdown={e => (lastPointerType = e.pointerType)}
    onpointerenter={e => { if (e.pointerType !== "touch") hover.scheduleOpen(); }}
    onpointerleave={e => { if (e.pointerType !== "touch") hover.scheduleClose(); }}
    onfocus={e => { if (e.currentTarget.matches(":focus-visible")) void hover.showNow(); }}
    onblur={e => { if (!tip?.contains(e.relatedTarget as Node | null)) hover.scheduleClose(); }}
    onclick={handleClick}
  >
    <time datetime={new Date(message.at).toISOString()}>{label}</time>
  </a>
  {#if hover.open}
    <div
      bind:this={tip}
      class="tip"
      role="tooltip"
      tabindex="-1"
      popover="manual"
      style:left={hover.pos.left + "px"}
      style:top={hover.pos.top + "px"}
      onpointerenter={hover.clearTimer}
      onpointerleave={e => { if (e.pointerType !== "touch") hover.scheduleClose(); }}
      {@attach feedback("MessageTimeTooltip")}
    >
      <div class="when">{fullTime}</div>
      <CopyLinkRow bind:this={copyRow} url={fullUrl} onError={() => room.toast("Couldn’t access your clipboard.")}/>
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
  .tip { animation: appear 130ms var(--ease-out-fast); }
</style>
