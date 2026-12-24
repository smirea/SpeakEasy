<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { logText, type ListItem } from "@repo/shared";
  import type { Room } from "./room.svelte.ts";

  // Who put it here and who changed it since.
  let { room, item }: { room: Room; item: ListItem } = $props();
  const day = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const entries = $derived([...(room.trip?.log ?? []), ...(room.trip?.listLog ?? [])]
    .filter(entry => entry.item === item.id && entry.action !== "add").sort((a, b) => b.at - a.at).slice(0, 4));
</script>

<ul {@attach feedback(undefined, () => ({ changes: entries.length }))}>
  <!-- The itinerary and the lists count their changes separately. -->
  {#each entries as entry (entry.action + entry.n)}<li>{room.member(entry.by).name} {logText(entry, id => room.member(id).name)} · {day(entry.at)}</li>{/each}
  <li>{room.member(item.author).name} added this · {day(item.at)}</li>
</ul>

<style>
  ul { margin:0; padding:14px 0 0; list-style:none; color:var(--muted); font-size:12px; line-height:1.6; }
</style>
