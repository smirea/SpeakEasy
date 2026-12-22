<script lang="ts">
  import { tick } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    displayCurrencyMatch,
    displayDistanceMatch,
    displayTemperatureMatch,
    tooltipCurrencies,
    tooltipDistances,
    tooltipPrices,
    tooltipTemperatures,
    type DistanceUnit,
    type TemperatureUnit,
    type UnitMatch,
  } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    match,
    insideLink = false,
  }: {
    room: Room;
    match: UnitMatch;
    insideLink?: boolean;
  } = $props();

  let anchor = $state<HTMLSpanElement>();
  let tip = $state<HTMLDivElement>();
  let open = $state(false);
  let pos = $state({ left: 0, top: 0, below: false });
  let timer: ReturnType<typeof setTimeout> | undefined;

  const shown = $derived.by(() => {
    if (match.kind === "currency") return displayCurrencyMatch(match, room.currency, room.rates);
    if (match.kind === "distance") return displayDistanceMatch(match, room.distance);
    return displayTemperatureMatch(match, room.temperature);
  });

  const rows = $derived.by((): { code: string; text: string }[] => {
    if (match.kind === "currency") {
      const codes = tooltipCurrencies(room.trip?.lists ?? [], room.rates, room.currency, match.currency);
      return tooltipPrices(match, codes, room.rates);
    }
    if (match.kind === "distance") return tooltipDistances(match);
    return tooltipTemperatures(match);
  });

  const activeCode = $derived(
    match.kind === "currency" ? room.currency : match.kind === "distance" ? room.distance : room.temperature,
  );
  const hasTip = $derived(rows.length > 0);
  const interactive = $derived(!insideLink && hasTip);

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
    const top = below ? Math.min(window.innerHeight - height - 8, rect.bottom + gap) : Math.max(8, rect.top - height - gap);
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    pos = { left, top, below };
  }

  async function showNow() {
    clearTimer();
    if (!hasTip) return;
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
    if (!hasTip) return;
    clearTimer();
    timer = setTimeout(() => void showNow(), 75);
  }

  function scheduleClose() {
    clearTimer();
    timer = setTimeout(hideNow, 120);
  }

  function choose(code: string) {
    if (match.kind === "currency") {
      const next = room.currency === code ? "" : code;
      room.updatePreferences({ currency: next }).catch(room.report);
    } else if (match.kind === "distance") {
      const next: DistanceUnit | "" = room.distance === code ? "" : (code as DistanceUnit);
      room.updatePreferences({ distance: next }).catch(room.report);
    } else {
      const next: TemperatureUnit | "" = room.temperature === code ? "" : (code as TemperatureUnit);
      room.updatePreferences({ temperature: next }).catch(room.report);
    }
    hideNow();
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

  $effect(() => () => clearTimer());
</script>

<svelte:document onpointerdown={handlePointerDown} onkeydown={handleKey}/>
<svelte:window onscroll={open ? place : undefined} onresize={open ? place : undefined}/>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
<span
  bind:this={anchor}
  class="unit"
  class:open
  class:interactive
  role={interactive ? "button" : undefined}
  aria-expanded={interactive ? open : undefined}
  aria-haspopup={interactive ? "menu" : undefined}
  tabindex={interactive ? 0 : undefined}
  onpointerenter={e => { if (e.pointerType !== "touch") scheduleOpen(); }}
  onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}
  onfocus={() => { if (anchor?.matches(":focus-visible")) void showNow(); }}
  onblur={e => { if (!tip?.contains(e.relatedTarget as Node | null)) scheduleClose(); }}
  onclick={e => {
    if (!interactive) return;
    if (window.getSelection()?.toString()) return;
    e.stopPropagation();
    if (open) hideNow();
    else void showNow();
  }}
  onkeydown={e => {
    if (!interactive) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) hideNow();
      else void showNow();
    }
  }}
  {@attach feedback("UnitValue", () => ({ kind: match.kind, raw: match.raw, shown }))}
>{shown}</span>{#if open && hasTip}
  <div
    bind:this={tip}
    class="tip"
    class:below={pos.below}
    role="menu"
    tabindex="-1"
    popover="manual"
    style:left={pos.left + "px"}
    style:top={pos.top + "px"}
    onpointerenter={clearTimer}
    onpointerleave={e => { if (e.pointerType !== "touch") scheduleClose(); }}
    {@attach feedback("UnitTooltip", () => ({ kind: match.kind, raw: match.raw, options: rows.map(r => r.code) }))}
  >
    <div class="orig">{match.raw}</div>
    <div class="vals">
      {#each rows as row (row.code)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={activeCode === row.code}
          class="val"
          class:active={activeCode === row.code}
          onclick={() => choose(row.code)}
        >{row.text}</button>
      {/each}
    </div>
  </div>
{/if}

<style>
  .unit {
    display: inline;
    text-decoration-line: underline;
    text-decoration-style: dotted;
    text-decoration-color: color-mix(in srgb, currentColor 38%, transparent);
    text-decoration-thickness: 1px;
    text-underline-offset: .18em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transition: text-decoration-color 115ms, color 115ms;
  }
  .unit.interactive {
    cursor: pointer;
  }
  .unit:hover, .unit.open, .unit:focus-visible {
    text-decoration-color: var(--accent);
    color: var(--accent-strong, var(--accent));
  }
  .tip {
    position: fixed;
    inset: auto;
    margin: 0;
    z-index: 30;
    min-width: 112px;
    max-width: min(260px, calc(100vw - 16px));
    padding: 6px;
    border-radius: 11px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--ink);
    box-shadow: var(--shadow);
    font: 13px/1.35 var(--font);
    font-variant-numeric: tabular-nums;
    text-align: left;
  }
  .orig {
    padding: 2px 6px 6px;
    margin-bottom: 4px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
  .vals {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .val {
    display: block;
    width: 100%;
    padding: 4px 7px;
    border-radius: 6px;
    color: var(--ink);
    font-size: 13px;
    font-weight: 520;
    white-space: nowrap;
    text-align: left;
  }
  .val:hover { background: var(--soft); }
  .val.active {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 640;
  }
  @media(prefers-reduced-motion:no-preference) {
    .tip { animation: appear 130ms var(--ease-out-fast); }
    .val:active { scale: .97; transition-duration: 60ms; }
  }
</style>
