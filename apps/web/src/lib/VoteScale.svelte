<script lang="ts" module>
  import { crossfade } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import { voteScaleStyle } from "@repo/shared";

  const [send, receive] = crossfade({ duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180, easing: cubicOut });
  // Cards draw the same scale in their own frame, so its style is shared text instead of component CSS.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(voteScaleStyle);
  document.adoptedStyleSheets.push(sheet);
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { voteLabels, voteLevels, type ListItem, type VoteLevel } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";

  // One line from "Must" to "No". Everyone's picture stands where they voted, and it fills from "No" up to your own vote.
  let { room, item }: { room: Room; item: ListItem } = $props();

  const last = voteLevels.length - 1;
  const mine = $derived<VoteLevel | undefined>(item.votes[room.user]);
  const place = $derived(mine ? voteLevels.indexOf(mine) : last);
  const votersAt = (level: VoteLevel) =>
    Object.keys(item.votes)
      .filter(id => item.votes[id] === level)
      .sort((a, b) => Number(b === room.user) - Number(a === room.user))
      .map(id => room.member(id));

  let tapped = $state<{ level: VoteLevel; motion: "cast" | "cleared" }>();
  function vote(level: VoteLevel) {
    tapped = { level, motion: mine === level ? "cleared" : "cast" };
    room.vote(item, mine === level ? null : level);
  }
</script>

<div class="vote-scale" class:vetoed={mine==="no"} role="group" aria-label={"Your vote on " + item.name}
  onpointerleave={()=>tapped=undefined}
  style:--rest={mine ? place : last / 2} style:--reach={(last - place) / last}
  {@attach feedback(undefined, () => ({ item: item.name, mine, votes: item.votes }))}>
  {#each voteLevels as level, index (level)}
    {@const voters = votersAt(level)}
    {@const shown = voters.length > 3 ? voters.slice(0, 2) : voters}
    <button class={["stop", level, { mine: mine===level, voted: voters.length > 0, reached: index > place }, tapped?.level===level && tapped.motion]}
      aria-pressed={mine===level}
      aria-label={voteLabels[level] + (voters.length ? ": " + voters.map(voter => voter.name).join(", ") : "")}
      title={voters.map(voter => voter.name).join(", ") || undefined}
      onclick={()=>vote(level)}>
      <span class="spot">
        <i class="dot"></i>
        {#each shown as voter (voter.id)}
          <span class="face" class:me={voter.id===room.user}
            in:receive={{ key: item.id + voter.id }} out:send={{ key: item.id + voter.id }}
            ><Avatar {room} member={voter} size={20} border={voter.id===room.user ? "var(--tone)" : "var(--behind,var(--surface))"}/></span>
        {/each}
        {#if voters.length > shown.length}<small class="extra">+{voters.length - shown.length}</small>{/if}
      </span>
      <span class="level">{voteLabels[level]}</span>
    </button>
  {/each}
  <span class="bead" aria-hidden="true"></span>
</div>

<style>
  .vote-scale { flex:1 1 264px; }
  .face :global(.avatar) { border-radius:50%; }
</style>
