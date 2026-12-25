<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    displayCurrencyMatch,
    displayDistanceMatch,
    displayTemperatureMatch,
    displayTimeMatch,
    tooltipCurrencies,
    tooltipDistances,
    tooltipPrices,
    tooltipTemperatures,
    tooltipTimes,
    type UnitMatch,
  } from "@repo/shared";
  import type { BlockHost } from "./blocks/host.ts";
  import { hoverCard } from "./hoverCard.svelte.ts";

  let {
    room,
    match,
    insideLink = false,
  }: {
    room: BlockHost;
    match: UnitMatch;
    insideLink?: boolean;
  } = $props();

  let anchor = $state<HTMLSpanElement>();
  let tip = $state<HTMLDivElement>();

  const shown = $derived.by(() => {
    if (match.kind === "currency") return displayCurrencyMatch(match, room.currency, room.rates);
    if (match.kind === "distance") return displayDistanceMatch(match, room.distance);
    if (match.kind === "temperature") return displayTemperatureMatch(match, room.temperature);
    return displayTimeMatch(match, room.timeFormat);
  });

  const rows = $derived.by((): { code: string; text: string }[] => {
    if (match.kind === "currency") {
      const codes = tooltipCurrencies(room.trip?.lists ?? [], room.rates, room.currency, match.currency);
      return tooltipPrices(match, codes, room.rates);
    }
    if (match.kind === "distance") return tooltipDistances(match);
    if (match.kind === "temperature") return tooltipTemperatures(match);
    return tooltipTimes(match);
  });

  const activeCode = $derived(
    match.kind === "currency"
      ? room.currency
      : match.kind === "distance"
        ? room.distance
        : match.kind === "temperature"
          ? room.temperature
          : room.timeFormat,
  );
  const hasTip = $derived(rows.length > 0);
  const interactive = $derived(!insideLink && hasTip);

  const hover = hoverCard({
    anchor: () => anchor, card: () => tip, enabled: () => hasTip, openDelay: 75, closeDelay: 120,
  });

  function choose(code: string) {
    void room.toggleUnitPreference(match.kind, code);
    hover.hideNow();
  }

  function handlePointerDown(event: PointerEvent) {
    if (!hover.open) return;
    // Not the target: from inside a shadow root, as in agents' HTML, that is the whole block.
    const path = event.composedPath();
    if (path.some(part => part === anchor || part === tip)) return;
    hover.hideNow();
  }
</script>

<svelte:document onpointerdown={handlePointerDown} onkeydown={hover.handleKey}/>
<svelte:window onscroll={hover.open ? hover.place : undefined} onresize={hover.open ? hover.place : undefined}/>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
<span
  bind:this={anchor}
  class="unit"
  class:open={hover.open}
  class:interactive
  class:long={shown.length > 20}
  role={interactive ? "button" : undefined}
  aria-expanded={interactive ? hover.open : undefined}
  aria-haspopup={interactive ? "menu" : undefined}
  tabindex={interactive ? 0 : undefined}
  onpointerenter={e => { if (e.pointerType !== "touch") hover.scheduleOpen(); }}
  onpointerleave={e => { if (e.pointerType !== "touch") hover.scheduleClose(); }}
  onfocus={() => { if (anchor?.matches(":focus-visible")) void hover.showNow(); }}
  onblur={e => { if (!tip?.contains(e.relatedTarget as Node | null)) hover.scheduleClose(); }}
  onclick={e => {
    if (!interactive) return;
    if (window.getSelection()?.toString()) return;
    e.stopPropagation();
    if (hover.open) hover.hideNow();
    else void hover.showNow();
  }}
  onkeydown={e => {
    if (!interactive) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (hover.open) hover.hideNow();
      else void hover.showNow();
    }
  }}
  {@attach feedback("UnitValue", () => ({ kind: match.kind, raw: match.raw, shown }))}
>{shown}</span>{#if hover.open && hasTip}
  <div
    bind:this={tip}
    class="tip"
    class:below={hover.pos.below}
    role="menu"
    tabindex="-1"
    popover="manual"
    style:left={hover.pos.left + "px"}
    style:top={hover.pos.top + "px"}
    onpointerenter={hover.clearTimer}
    onpointerleave={e => { if (e.pointerType !== "touch") hover.scheduleClose(); }}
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
  /* A range in two currencies is wider than a phone's column. */
  .unit.long { white-space: normal; }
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
  .tip { animation: appear 130ms var(--ease-out-fast); }
  .val:active { scale: .97; transition-duration: 60ms; }
</style>
