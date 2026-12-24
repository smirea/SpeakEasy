<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ArrowRight } from "@whimsical-icons/lucide-svelte";
  import { formatPlan, moveText, type Proposed } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import Decide from "./Decide.svelte";
  import Struck from "./Struck.svelte";
  import type { BlockHost } from "./blocks/host.ts";

  // What someone would change about one item, next to who, and why.
  let { room, proposed, several = false }: { room: BlockHost; proposed: Proposed; /** It is planned more than once, so a move says which one it is about. */ several?: boolean } = $props();
  const { kind, proposal, entry } = $derived(proposed), member = $derived(room.member(proposal.by));
  const when = $derived(kind === "move" ? moveText(proposed, true, room.timeFormat) : formatPlan(entry.plan, room.timeFormat));
</script>

<div class="line" {@attach feedback(undefined, () => ({ kind, item: entry.item.name, by: member.name }))}>
  <Avatar {room} {member} size={20}/>
  <p>{#if kind === "move"}{#if several}<span>{formatPlan(proposed.from!.plan, room.timeFormat)}</span>{/if}<ArrowRight size={14}/>{/if}<b><Struck name={when} out={kind === "remove"}/></b>{#if proposal.option}<span>{proposal.option}</span>{/if}{#if proposal.note}<span>{proposal.note}</span>{/if}</p>
  {#if room.accept && room.dismiss}<Decide accept={() => room.accept?.([proposed])} reject={() => room.dismiss?.([proposed])}/>{/if}
</div>

<style>
  .line { display:flex; align-items:center; gap:8px; min-height:40px; }
  p { flex:1; display:flex; flex-wrap:wrap; align-items:center; gap:0 7px; min-width:0; margin:0; color:var(--dim); font-size:13px; line-height:1.4; }
  p > :global(svg) { flex:none; color:var(--accent); }
  b { color:var(--ink); font-weight:600; }
</style>
