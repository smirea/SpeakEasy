<script lang="ts">
  import type { ViewGroup } from "@repo/shared";
  import Card from "./Card.svelte";
  import Feature from "./Feature.svelte";
  import type { BlockHost } from "./host.ts";
  import Track from "./Track.svelte";

  // Cards to swipe through. They stay upright however wide the window is, and on a phone two of them show and a bit of the next.
  let { room, groups }: { room: BlockHost; groups: ViewGroup[] } = $props();
</script>

{#each groups as group, g (g)}
  {#if group.title}<h4 class="title">{group.title}</h4>{/if}
  {#if group.rows.length === 1 && group.rows[0].item}<Feature {room} row={group.rows[0]}/>
  {:else}<div class="cards" class:plain={!group.rows.some(row => row.item?.photo)}>
    <Track label={group.title ?? "Places"}>
      {#each group.rows as row (row.id)}<div class="slot" data-item={row.item?.id}><Card {room} {row}/></div>{/each}
    </Track>
  </div>{/if}
{/each}

<style>
  .title { margin:0; padding:14px var(--gutter-end,0px) 9px var(--gutter-start,0px); font-size:13.5px; font-weight:620; }
  .slot { flex:1 0 var(--card-width,clamp(158px,43.5cqi,236px)); max-width:calc(var(--card-width,236px) * 1.24); height:var(--card-height,236px); }
  .plain .slot { height:200px; }
  @container block (min-width:560px) { .cards { --card-width:236px; --card-height:316px; } }
  @container block (min-width:1200px) { .cards { --card-width:264px; --card-height:350px; } }
</style>
