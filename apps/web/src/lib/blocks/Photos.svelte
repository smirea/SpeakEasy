<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { BlockHost } from "./host.ts";
  import Lightbox from "./Lightbox.svelte";

  // One picture keeps its shape. Several share a mosaic. The first picture of a page is its cover, across the whole width.
  let { photos, room, lead = false, cover }: {
    photos: { src: string; alt?: string }[];
    room: Pick<BlockHost, "photo">;
    lead?: boolean;
    cover?: { current?: string; set: (src: string) => void };
  } = $props();
  let open = $state<number>();
  let failed = $state<Record<string, boolean>>({});
  const good = $derived(photos.filter(photo => !failed[photo.src]));
  const shown = $derived(good.slice(0, 5));
</script>

{#if good.length}
  <div class="photos n{shown.length}" class:lead {@attach feedback(undefined, () => ({ count: photos.length, lead }))}>
    {#each shown as photo, i (photo.src)}
      <button aria-label={photo.alt || `Photo ${i + 1}`} onclick={() => (open = i)}>
        <img src={room.photo(photo.src, lead && !i)} alt={photo.alt ?? ""} loading={lead && !i ? "eager" : "lazy"} decoding="async" onerror={() => (failed[photo.src] = true)}/>
        {#if i === shown.length - 1 && good.length > shown.length}<span>+{good.length - shown.length}</span>{/if}
      </button>
    {/each}
  </div>
  {#if good.length === 1 && good[0].alt && !lead}<p>{good[0].alt}</p>{/if}
{/if}
{#if open !== undefined}<Lightbox {room} photos={good} start={open} {cover} close={() => (open = undefined)}/>{/if}

<style>
  .photos { display:grid; gap:2px; height:clamp(200px,48cqi,420px); max-width:960px; margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  button { position:relative; min-width:0; min-height:0; overflow:hidden; background:var(--soft); cursor:zoom-in; }
  img { width:100%; height:100%; max-width:none; object-fit:cover; transition:scale 260ms var(--ease-out-fast); }
  @media(hover:hover) { button:hover img { scale:1.02; } }
  .n1 { height:auto; }
  .n1 button { justify-self:start; max-width:100%; background:none; }
  .n1 img { width:auto; max-width:100%; height:auto; max-height:min(70dvh,560px); }
  .photos.lead { grid-auto-rows:minmax(0,1fr); max-width:none; margin-inline:0; height:var(--lead-height,clamp(210px,44cqi,440px)); }
  .n1.lead button { justify-self:stretch; }
  .n1.lead img { width:100%; height:100%; max-height:none; }
  .n2 { grid-template-columns:1fr 1fr; }
  .n3, .n4, .n5 { grid-template:1fr 1fr / 2fr 1fr; }
  .n3 button:first-child, .n4 button:first-child, .n5 button:first-child { grid-row:1 / 3; }
  .n4 { grid-template:repeat(3,1fr) / 2fr 1fr; }
  .n4 button:first-child { grid-row:1 / 4; }
  .n5 { grid-template:1fr 1fr / 2fr 1fr 1fr; }
  span { position:absolute; inset:0; display:grid; place-items:center; background:#0009; color:#fff; font-size:19px; font-weight:600; }
  p { margin:0; padding:7px var(--gutter-end,0px) 0 var(--gutter-start,0px); color:var(--muted); font-size:12.5px; }
</style>
