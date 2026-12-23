<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { ViewGroup } from "@repo/shared";
  import Cover from "./Cover.svelte";
  import type { BlockHost } from "./host.ts";
  import ItemText from "./ItemText.svelte";
  import Track from "./Track.svelte";

  // Pictures to swipe through. Cards share the whole width while they fit, and one alone takes all of it.
  let { room, groups }: { room: BlockHost; groups: ViewGroup[] } = $props();
</script>

{#each groups as group, g (g)}
  {#if group.title}<h4 class="title">{group.title}</h4>{/if}
  <div class="cards" class:one={group.rows.length === 1} class:plain={!group.rows.some(row => row.item?.photo)}>
    <Track label={group.title ?? "Places"}>
      {#each group.rows as row (row.id)}
        <article class="card" data-item={row.item?.id} {@attach feedback("StripCard", () => ({ name: row.name }))}>
          <div class="picture"><Cover {room} {row}/></div>
          <div class="words"><ItemText {room} {row} over="all" clamp/></div>
        </article>
      {/each}
    </Track>
  </div>
{/each}

<style>
  .title { margin:0; padding:14px var(--gutter-end,0px) 9px var(--gutter-start,0px); font-size:13.5px; font-weight:620; }
  .cards { --arrow-top:76px; border-block:1px solid var(--line); }
  .cards .card { display:flex; flex:1 0 min(286px,76cqi); flex-direction:column; max-width:760px; }
  .card:not(:last-child) { box-shadow:2px 0 0 var(--surface),3px 0 0 var(--line); }
  .picture { height:clamp(196px,24cqi,290px); }
  .plain { --arrow-top:32px; }
  .plain .picture { height:124px; }
  .words { flex:1; padding:10px 14px 11px; }
  .one .card { max-width:none; }
  .one .picture { height:min(58cqi,320px); }
  .one.plain .picture { height:112px; }
  @container block (min-width:620px) {
    .one .card { display:grid; grid-template-columns:minmax(0,min(56%,720px)) minmax(0,1fr); }
    .one .picture { height:100%; min-height:clamp(210px,24cqi,300px); }
    .one.plain .picture { min-height:128px; }
    .one .words { padding:16px max(18px,var(--gutter-end,0px)) 16px 20px; }
  }
</style>
