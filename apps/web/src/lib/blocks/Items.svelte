<script lang="ts">
  import { viewItems, type PartOf } from "@repo/shared";
  import Compare from "./Compare.svelte";
  import Days from "./Days.svelte";
  import type { BlockHost } from "./host.ts";
  import Map from "./Map.svelte";
  import Rows from "./Rows.svelte";
  import Strip from "./Strip.svelte";

  let { part, room, article = false }: { part: PartOf<"items">; room: BlockHost; article?: boolean } = $props();
  const groups = $derived(viewItems(part, room.trip, room.timeFormat));
</script>

{#if part.view === "days"}<Days {room} {part} {groups} {article}/>
{:else if !groups.some(group => group.rows.length)}<p>Nothing here yet.</p>
{:else if part.view === "strip"}<Strip {room} {groups}/>
{:else if part.view === "map"}<Map {room} {part} {groups} {article}/>
{:else if part.view === "compare"}<Compare {room} {part} {groups}/>
{:else}<Rows {room} {groups} {article}/>{/if}

<style>
  p { margin:0; padding:4px var(--gutter-end,0px) 4px var(--gutter-start,0px); color:var(--muted); font-size:13px; }
</style>
