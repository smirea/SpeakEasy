<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { ViewGroup } from "@repo/shared";
  import type { BlockHost } from "./host.ts";
  import ItemPhoto from "./ItemPhoto.svelte";
  import ItemText from "./ItemText.svelte";
  import Track from "./Track.svelte";

  let { room, groups }: { room: BlockHost; groups: ViewGroup[] } = $props();
  // A strip with one or two places has room to show them larger.
  const few = $derived(groups.flatMap(group => group.rows).length < 3);
</script>

{#each groups as group, g (g)}
  {#if group.title}<h4 class="title">{group.title}</h4>{/if}
  <div class="cards" class:few>
    <Track label={group.title ?? "Places"}>
      {#each group.rows as row (row.id)}
        <article class="card" data-item={row.item?.id} {@attach feedback("StripCard", () => ({ name: row.name }))}>
          <button class="cover" tabindex="-1" aria-label={row.name} disabled={!row.item} onclick={() => row.item && room.open(row.item)}><ItemPhoto {room} item={row.item} size={30}/></button>
          <div class="words"><ItemText {room} {row} clamp/></div>
        </article>
      {/each}
    </Track>
  </div>
{/each}

<style>
  .title { margin:0; padding:14px var(--gutter-end,0px) 8px var(--gutter-start,0px); font-size:13px; font-weight:620; }
  .cards { --arrow-height:164px; border-block:1px solid var(--line); }
  .card { display:flex; flex-direction:column; width:min(266px,72cqi); }
  .card:not(:last-child) { box-shadow:2px 0 0 var(--surface),3px 0 0 var(--line); }
  .few .card { width:min(330px,82cqi); }
  .cover { display:block; width:100%; height:164px; overflow:hidden; }
  .cover:disabled { opacity:1; }
  @media(hover:hover) { .cover:not(:disabled):hover :global(img) { scale:1.03; } }
  .words { flex:1; padding:10px 14px 9px 0; }
  .card:not(:first-child) .words { padding-left:13px; }
</style>
