<script lang="ts">
  import type { ViewGroup } from "@repo/shared";
  import Card from "./Card.svelte";
  import type { BlockHost } from "./host.ts";
  import Track from "./Track.svelte";

  // Cards to swipe through. They share the whole width while they fit, and on a phone two of them show and a bit of the next.
  let { room, groups }: { room: BlockHost; groups: ViewGroup[] } = $props();
</script>

{#each groups as group, g (g)}
  {#if group.title}<h4 class="title">{group.title}</h4>{/if}
  <div class="cards" class:plain={!group.rows.some(row => row.item?.photo)}>
    <Track label={group.title ?? "Places"}>
      {#each group.rows as row (row.id)}<div class="slot" data-item={row.item?.id}><Card {room} {row}/></div>{/each}
    </Track>
  </div>
{/each}

<style>
  .title { margin:0; padding:14px var(--gutter-end,0px) 9px var(--gutter-start,0px); font-size:13.5px; font-weight:620; }
  .slot { flex:1 0 clamp(158px,43.5cqi,236px); max-width:620px; height:var(--card-height,236px); }
  /* One alone needs less height to look right, and has the width for its words. */
  .slot:only-child { height:var(--card-alone,236px); }
  .plain .slot { height:200px; }
  @container block (min-width:560px) { .cards { --card-height:300px; --card-alone:300px; } }
</style>
