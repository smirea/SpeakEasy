<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check, X } from "@whimsical-icons/lucide-svelte";
  import type { Proposed } from "@repo/shared";
  import type { BlockHost } from "./blocks/host.ts";
  import { touchTip } from "./touchTip.ts";

  // The two taps that settle a proposal. A removal says them in words, where a check could mean either.
  let { room, proposed, preview }: { room: Required<Pick<BlockHost, "accept" | "dismiss">>; proposed: Proposed[]; /** Shows what accepting would do while someone points at it. */ preview?: (on: boolean) => void } = $props();
  const removes = $derived(proposed.every(({ kind }) => kind === "remove")), moves = $derived(proposed.every(({ kind }) => kind === "move"));
  const point = { onpointerenter: (event: PointerEvent) => { if (event.pointerType === "mouse") preview?.(true); }, onpointerleave: () => preview?.(false) };
</script>

<span class="actions" class:words={removes} {@attach feedback(undefined, () => ({ count: proposed.length, removes }))}>
  {#if removes}
    <button onclick={() => void room.dismiss(proposed)}>Keep</button>
    <button class="yes" {...point} onclick={() => { preview?.(false); void room.accept(proposed); }}>Take off</button>
  {:else}
    <button class="yes" {...point} title={moves ? "Move it there" : "Add to the itinerary"} aria-label={moves ? "Move it there" : "Add to the itinerary"} {@attach touchTip} onclick={() => { preview?.(false); void room.accept(proposed); }}><Check size={18}/></button>
    <button title="Turn down" aria-label="Turn down" {@attach touchTip} onclick={() => void room.dismiss(proposed)}><X size={16}/></button>
  {/if}
</span>

<style>
  .actions { position:relative; flex:none; display:inline-flex; align-items:center; align-self:center; }
  button { display:grid; place-items:center; min-width:34px; height:40px; color:var(--muted); transition:color 120ms, scale 120ms var(--ease-out-fast); }
  button:hover { color:var(--ink); }
  button:active { scale:.88; }
  .yes, .yes:hover { color:var(--accent); }
  .words { gap:14px; font-size:13px; font-weight:560; }
  .words button { min-width:0; height:30px; }
  .words .yes, .words .yes:hover { color:var(--danger); }
</style>
