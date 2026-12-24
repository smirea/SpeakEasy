<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight } from "@whimsical-icons/lucide-svelte";
  import { formatClockText, itemHistory, type ListItem } from "@repo/shared";
  import { day } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  // Who put it here and what changed since. It starts folded and stays the way the person left it.
  let { room, item }: { room: Room; item: ListItem } = $props();
  const lines = $derived(itemHistory(item, room.trip, id => room.member(id).name));
  const open = $derived(room.folds.isOpen("item:history", false));
</script>

<div {@attach feedback(undefined, () => ({ changes: lines.length, open }))}>
  <button class="fold" aria-expanded={open} onclick={() => room.folds.set("item:history", !open, false)}>
    <span class="turn" class:unfolded={open}><ChevronRight size={14}/></span>History<small>{lines.length > 1 ? `changed ${day(lines[0].at)}` : `added ${day(lines[0].at)}`}</small>
  </button>
  {#if open}
    <ol>
      {#each lines as { by, at, text }, i (`${at}:${i}`)}
        <li><Avatar {room} member={room.member(by)} size={20}/><p><b>{room.member(by).name}</b> {formatClockText(text, room.timeFormat)}</p><time datetime={new Date(at).toISOString()}>{day(at)}</time></li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .fold { display:flex; align-items:center; gap:5px; margin-left:-3px; padding:5px 0; color:var(--dim); font-size:13px; font-weight:560; }
  .fold:hover { color:var(--ink); }
  .fold small { margin-left:4px; color:var(--muted); font-size:12.5px; font-weight:450; }
  .turn { display:inline-flex; transition:rotate 150ms var(--ease-out-fast); }
  .turn.unfolded { rotate:90deg; }
  ol { margin:2px 0 0; padding:0; list-style:none; animation:reveal 150ms var(--ease-out-fast); }
  li { display:flex; gap:9px; padding:5px 0; color:var(--dim); font-size:13px; line-height:20px; }
  p { flex:1; min-width:0; overflow-wrap:anywhere; }
  b { color:var(--ink); font-weight:560; }
  time { flex:none; color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
</style>
