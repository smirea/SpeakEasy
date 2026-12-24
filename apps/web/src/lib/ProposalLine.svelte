<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, moveText, type Proposed } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import ProposalActions from "./ProposalActions.svelte";
  import type { Room } from "./room.svelte.ts";

  // Who proposes what for one item, in words, with the taps that settle it.
  let { room, proposed }: { room: Room; proposed: Proposed } = $props();
  const { kind, proposal, entry } = $derived(proposed), member = $derived(room.member(proposal.by));
  const when = $derived(kind === "move" ? moveText(proposed, true, room.timeFormat) : formatPlan(entry.plan, room.timeFormat));
</script>

<div class="line" {@attach feedback(undefined, () => ({ kind, item: entry.item.name, by: member.name }))}>
  <Avatar {room} {member} size={24}/>
  <p>{member.name} proposes {kind === "remove" ? "taking it off" : kind === "move" ? "moving it to" : ""} <b>{when}</b>{#if proposal.option}<span> for {proposal.option}</span>{/if}{#if proposal.note}<small>{proposal.note}</small>{/if}</p>
  <ProposalActions {room} proposed={[proposed]}/>
</div>

<style>
  .line { display:flex; align-items:center; gap:10px; min-height:44px; }
  p { flex:1; min-width:0; color:var(--dim); font-size:13.5px; line-height:1.4; }
  b { color:var(--ink); font-weight:600; }
  small { display:block; color:var(--muted); font-size:12.5px; }
</style>
