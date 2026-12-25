<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ArrowRight } from "@whimsical-icons/lucide-svelte";
  import { formatPlan, moveText, type Proposed } from "@repo/shared";
  import Settle from "./Settle.svelte";
  import Swipe from "./Swipe.svelte";
  import Struck from "./Struck.svelte";
  import type { BlockHost } from "./blocks/host.ts";

  // What someone would change about one item, why, and who.
  let { room, proposed, several = false, short, swipes, leave }: { room: BlockHost; proposed: Proposed; short?: boolean; /** It is a row of a list. */ swipes?: boolean; leave?: () => void; /** It is planned more than once, so a move says which one it is about. */ several?: boolean } = $props();
  const { kind, proposal, entry } = $derived(proposed);
  const when = $derived(kind === "move" ? moveText(proposed, true, room.timeFormat) : formatPlan(entry.plan, room.timeFormat));
</script>

<div class="line" {@attach feedback(undefined, () => ({ kind, item: entry.item.name }))}>
  <p>{#if kind === "move"}{#if several}<span>{formatPlan(proposed.from!.plan, room.timeFormat)}</span>{/if}<ArrowRight size={14}/>{/if}<b><Struck name={when} out={kind === "remove"}/></b>{#if proposal.option}<span>{proposal.option}</span>{/if}{#if proposal.note}<span>{proposal.note}</span>{/if}</p>
  <Settle {room} {proposed} {short} {swipes} {leave}/>
  {#if swipes && room.accept && room.dismiss}<Swipe accept={() => room.accept?.([proposed])} reject={() => room.dismiss?.([proposed])}/>{/if}
</div>

<style>
  .line { position:relative; display:flex; align-items:center; gap:8px; min-height:40px; }
  p { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:0 7px; min-width:0; margin:0; color:var(--dim); font-size:13px; line-height:1.4; }
  p > :global(svg) { flex:none; color:var(--accent); }
  b { color:var(--ink); font-weight:600; }
</style>
