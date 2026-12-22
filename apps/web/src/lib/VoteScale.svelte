<script lang="ts" module>
  import { crossfade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";

  const [send, receive] = crossfade({ duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180, easing: cubicOut });
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { voteLabels, voteLevels, type ListItem, type VoteLevel } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";

  // One line from "Must" to "No", in the same order as the buttons in messages. Everyone's picture stands where
  // they voted, and it fills from "No" up to your own vote.
  let { room, item }: { room: Room; item: ListItem } = $props();

  const mine = $derived<VoteLevel | undefined>(item.votes[room.user]);
  const reach = $derived(mine ? voteLevels.length - 1 - voteLevels.indexOf(mine) : 0);
  const votersAt = (level: VoteLevel) =>
    Object.keys(item.votes)
      .filter(id => item.votes[id] === level)
      .sort((a, b) => Number(b === room.user) - Number(a === room.user))
      .map(id => room.member(id));
</script>

<div class="scale" class:no={mine==="no"} role="group" aria-label={"Your vote on " + item.name}
  style:--reach={reach / (voteLevels.length - 1)}
  {@attach feedback(undefined, () => ({ item: item.name, mine, votes: item.votes }))}>
  {#each voteLevels as level, index (level)}
    {@const voters = votersAt(level)}
    {@const shown = voters.length > 3 ? voters.slice(0, 2) : voters}
    <button class="stop" class:mine={mine===level} class:voted={voters.length > 0} class:reached={!!mine && index > voteLevels.indexOf(mine)}
      aria-pressed={mine===level}
      aria-label={voteLabels[level] + (voters.length ? ": " + voters.map(voter => voter.name).join(", ") : "")}
      title={voters.map(voter => voter.name).join(", ") || undefined}
      onclick={()=>room.vote(item, mine===level ? null : level)}>
      <span class="spot">
        <i></i>
        {#each shown as voter (voter.id)}
          <span class="face" class:me={voter.id===room.user}
            in:receive={{ key: item.id + voter.id }} out:send={{ key: item.id + voter.id }}><Avatar {room} member={voter} size={20}/></span>
        {/each}
        {#if voters.length > shown.length}<small>+{voters.length - shown.length}</small>{/if}
      </span>
      <span class="level">{voteLabels[level]}</span>
    </button>
  {/each}
</div>

<style>
  .scale { --tone:var(--accent); position:relative; display:flex; flex:1 1 264px; max-width:350px; margin-left:-22px; }
  .scale.no { --tone:var(--danger); }
  /* The line runs between the centers of the first and last of five equal stops. */
  .scale::before, .scale::after { content:""; position:absolute; top:14px; left:10%; width:80%; height:2px; border-radius:2px; pointer-events:none; }
  .scale::before { background:var(--line); }
  .scale::after { background:var(--tone); transform-origin:right; transform:scaleX(var(--reach)); transition:transform 190ms var(--ease-out-fast); }
  .stop {
    position:relative; z-index:1; display:flex; flex:1 1 0; flex-direction:column; align-items:center; min-width:0; padding:3px 0 4px;
    border-radius:9px; color:var(--muted); font-size:11px; font-weight:520; line-height:1.3; white-space:nowrap; outline-offset:-1px;
  }
  .spot { position:relative; display:flex; align-items:center; justify-content:center; height:24px; }
  i {
    position:absolute; left:50%; top:50%; width:8px; height:8px; margin:-4px; border-radius:50%;
    background:var(--edge); box-shadow:0 0 0 3px var(--behind,var(--surface));
    transition:background-color 140ms, scale 160ms var(--ease-settle);
  }
  .reached i { background:var(--tone); }
  .voted i { scale:0; }
  .face { position:relative; display:flex; border-radius:50%; box-shadow:0 0 0 2px var(--behind,var(--surface)); }
  .face :global(.avatar) { border-radius:50%; }
  .face + .face { margin-left:-3px; }
  .face.me { z-index:1; box-shadow:0 0 0 2px var(--tone); }
  small { position:relative; margin-left:2px; padding:1px 5px; border-radius:9px; background:var(--hover); color:var(--ink); font-size:10px; font-weight:620; }
  .level { transition:color 115ms; }
  .voted .level { color:var(--dim); }
  .stop.mine .level { color:var(--tone); font-weight:650; }
  @media(hover:hover) {
    .stop:hover .level { color:var(--ink); }
    .stop:not(.voted):hover i { background:var(--accent); scale:1.6; }
  }
  @media(prefers-reduced-motion:no-preference) {
    .stop:active .spot { scale:.86; transition-duration:65ms; }
    .spot { transition:scale 155ms var(--ease-settle); }
  }
  @media(max-width:760px) { .scale { margin-left:-8px; } .stop { padding:7px 0 8px; } .scale::before, .scale::after { top:18px; } }
</style>
