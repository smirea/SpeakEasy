<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemPhotos, type ViewRow } from "@repo/shared";
  import Cover from "./Cover.svelte";
  import type { BlockHost } from "./host.ts";
  import ItemText from "./ItemText.svelte";
  import Photos from "./Photos.svelte";

  // One place on its own has room for everything: its pictures, and beside them all that is known about it.
  let { room, row }: { room: BlockHost; row: ViewRow } = $props();
  const photos = $derived(row.item ? itemPhotos(row.item).map(src => ({ src, alt: row.name })) : []);
</script>

<div class="feature" data-item={row.item?.id} {@attach feedback(undefined, () => ({ name: row.name, photos: photos.length }))}>
  <div class="pictures">{#if photos.length}<Photos {room} {photos} lead/>{:else}<Cover {room} {row} show="nothing" quick={false}/>{/if}</div>
  <div class="words"><ItemText {room} {row} whole/></div>
</div>

<style>
  .feature { display:grid; margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  .pictures { min-width:0; --lead-height:clamp(200px,52cqi,300px); }
  .pictures:not(:has(:global(.photos))) { height:120px; }
  .words { min-width:0; padding:11px 0 0; }
  @container block (min-width:760px) {
    .feature { grid-template-columns:minmax(0,1.45fr) minmax(330px,1fr); gap:22px; max-width:1120px; }
    .pictures { --lead-height:clamp(270px,25cqi,340px); }
    .pictures:not(:has(:global(.photos))) { height:auto; min-height:200px; }
    .words { padding:0; }
  }
</style>
