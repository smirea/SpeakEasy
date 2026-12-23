<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemIcon, type ListItem } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import type { BlockHost } from "./host.ts";

  // An item's cover, or the drawing of its type. It fills whatever holds it.
  let { room, item, size = 22 }: { room: BlockHost; item?: ListItem; size?: number } = $props();
  let failed = $state("");
</script>

<span class="photo" {@attach feedback(undefined, () => ({ item: item?.name, hasPhoto: !!item?.photo }))}>
  {#if item?.photo && failed !== item.photo}
    {@const photo = item.photo}
    <img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed = photo)}/>
  {:else}<ItemIcon type={item ? itemIcon(item).icon : "place"} {size}/>{/if}
</span>

<style>
  .photo { position:relative; display:grid; place-items:center; width:100%; height:100%; min-height:0; overflow:hidden; background:var(--soft); color:color-mix(in srgb,var(--muted) 60%,transparent); }
  img { position:absolute; inset:0; width:100%; height:100%; max-width:none; object-fit:cover; transition:scale 260ms var(--ease-out-fast); }
</style>
