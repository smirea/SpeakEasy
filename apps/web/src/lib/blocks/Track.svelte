<script lang="ts">
  import type { Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { nextStripOffset, stripEdges } from "@repo/shared";

  // A row that scrolls sideways. It starts in line with the text, and what is scrolled passes through to both edges. A finger or trackpad swipes it, a mouse gets arrows.
  let { label, one = false, at = $bindable(0), children }: {
    label: string;
    /** Stops at every card, for swiping through them one by one. */
    one?: boolean;
    /** The card at the start. Setting it scrolls there. */
    at?: number;
    children: Snippet;
  } = $props();
  let track = $state<HTMLDivElement>();
  let edges = $state({ atStart: true, atEnd: true });
  let seen = 0;
  /** Where a scroll of our own is going, so the cards it passes don't count as chosen. */
  let going: number | undefined;

  const pad = () => parseFloat(getComputedStyle(track!).paddingInlineStart) || 0;
  const cards = () => [...track!.children] as HTMLElement[];
  function sync() {
    if (!track) return;
    const { atStart, atEnd } = stripEdges(track.scrollLeft, track.clientWidth, track.scrollWidth);
    if (atStart !== edges.atStart || atEnd !== edges.atEnd) edges = { atStart, atEnd };
    if (going !== undefined && Math.abs(track.scrollLeft - going) > 3) return;
    going = undefined;
    if (!one) return;
    const start = track.scrollLeft + pad();
    const all = cards();
    const near = atEnd && !atStart ? all.length - 1 : all.findIndex(card => card.offsetLeft + card.offsetWidth / 2 > start);
    if (near >= 0 && near !== seen) at = seen = near;
  }
  function go(left: number, behavior: ScrollBehavior = "smooth") {
    if (!track) return;
    const { maxScroll } = stripEdges(track.scrollLeft, track.clientWidth, track.scrollWidth);
    const target = Math.max(0, Math.min(maxScroll, left));
    if (Math.abs(target - track.scrollLeft) < 2) return;
    going = target;
    track.scrollTo({ left: target, behavior });
  }
  function step(direction: 1 | -1) {
    if (!track) return;
    const { maxScroll } = stripEdges(track.scrollLeft, track.clientWidth, track.scrollWidth), start = pad();
    const stops = cards().map(card => ({ left: card.offsetLeft - start, right: card.offsetLeft - start + card.offsetWidth }));
    const target = nextStripOffset(stops, going ?? track.scrollLeft, track.clientWidth - start, maxScroll, direction);
    go(target);
    if (one) at = seen = Math.max(0, stops.findIndex(stop => stop.left >= target - 2));
  }
  $effect(() => {
    if (!track || at === seen) return;
    seen = at;
    const card = cards()[at];
    if (card) go(card.offsetLeft - pad());
  });
  $effect(() => {
    if (!track) return;
    const observer = new ResizeObserver(sync);
    observer.observe(track);
    for (const card of cards()) observer.observe(card);
    return () => observer.disconnect();
  });
</script>

<div class="strip" {@attach feedback(undefined, () => ({ label, at }))}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="track" class:one bind:this={track} role="group" aria-label={label} tabindex={edges.atStart && edges.atEnd ? -1 : 0}
    onscroll={sync} onscrollend={() => { going = undefined; sync(); }} onwheel={() => (going = undefined)} onpointerdown={() => (going = undefined)}>{@render children()}</div>
  {#each [-1, 1] as const as direction (direction)}
    <button class="arrow" class:next={direction === 1} aria-label={direction === 1 ? "Next" : "Previous"} tabindex="-1"
      disabled={direction === 1 ? edges.atEnd : edges.atStart} onclick={() => step(direction)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={direction === 1 ? "m9 18 6-6-6-6" : "m15 18-6-6 6-6"}/></svg>
    </button>
  {/each}
</div>

<style>
  .strip { position:relative; }
  .track {
    position:relative; display:flex; gap:var(--track-gap,2px); overflow-x:auto; overflow-y:hidden; overscroll-behavior-x:contain; scrollbar-width:none;
    padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); scroll-padding-inline-start:var(--gutter-start,0px); scroll-snap-type:x proximity; outline-offset:-2px;
  }
  .track::-webkit-scrollbar { display:none; }
  .one { scroll-snap-type:x mandatory; }
  /* Weighs nothing, so a child's own size wins whichever style loads first. Inside agents' HTML this one comes last. */
  :where(.track) > :global(*) { flex:none; scroll-snap-align:start; }
  .arrow {
    position:absolute; z-index:2; top:var(--arrow-top,calc(50% - 30px)); left:0; display:none; place-items:center; width:36px; height:60px;
    background:color-mix(in srgb,var(--surface) 86%,transparent); color:var(--ink); opacity:0; transition:opacity 140ms;
  }
  .arrow.next { left:auto; right:0; }
  @media(hover:hover) {
    .arrow { display:grid; }
    .strip:hover .arrow:not(:disabled) { opacity:.86; }
    .strip .arrow:not(:disabled):hover { opacity:1; color:var(--accent); }
    .arrow:disabled { pointer-events:none; }
  }
</style>
