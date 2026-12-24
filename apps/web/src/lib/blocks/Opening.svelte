<script lang="ts">
  import type { Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { PageLayout } from "@repo/shared";
  import RichText from "../RichText.svelte";
  import type { Room } from "../room.svelte.ts";
  import Photos from "./Photos.svelte";

  // What a page is about, on the picture it opens with: who wrote it, its first words and its key numbers. It is as tall as
  // they need, with the picture in view above them.
  let { cover, room, byline }: { cover: NonNullable<PageLayout["cover"]>; room: Room; byline?: Snippet } = $props();
</script>

<header class="opening" {@attach feedback(undefined, () => ({ lead: cover.lead, photos: cover.photos.length }))}>
  <Photos photos={cover.photos} {room} lead/>
  <div class="says">
    <div class="column">
      {@render byline?.()}
      {#if cover.lead}<div class="lead"><RichText text={cover.lead} {room} article/></div>{/if}
      {#if cover.facts}<div class="facts"><RichText text={cover.facts} {room} article/></div>{/if}
    </div>
  </div>
</header>

<style>
  .opening {
    display:grid; container:block / inline-size; margin-inline:calc(-1 * var(--gutter-start,0px)) calc(-1 * var(--gutter-end,0px)); background:#1d151c; --lead-height:100%;
    /* On a photo every theme is dark. */
    --ink:#fff; --dim:rgb(255 255 255/.9); --muted:rgb(255 255 255/.8); --line:rgb(255 255 255/.4); --accent:var(--photo-accent); color:var(--ink);
  }
  .opening > :global(*) { grid-area:1 / 1; }
  .opening { position:relative; }
  .opening > :global(.photos) { position:absolute; inset:0; }
  .says { position:relative; display:flex; align-items:end; min-height:clamp(300px,52cqi,480px); padding-top:clamp(130px,24cqi,230px); pointer-events:none; text-shadow:0 1px 2px rgb(0 0 0/.35); }
  /* As tall as the words, so they read on any picture and the rest of it stays clear. */
  .column { width:100%; padding:70px var(--gutter-end,0px) 22px var(--gutter-start,0px); background:linear-gradient(to top,rgb(8 4 8/.86),rgb(8 4 8/.62) calc(100% - 100px),transparent); }
  .column :global(a) { pointer-events:auto; color:inherit; }
  .column :global([data-unit]) { pointer-events:auto; }
  .column :global(:is(.byline, .byline *)) { margin-bottom:0; color:var(--dim); }
  .lead { margin-top:9px; }
  .lead :global(.article) { max-width:62ch; font-size:clamp(16px,2.6cqi,20px); font-weight:480; line-height:1.45; letter-spacing:-.012em; }
  .lead :global(p) { max-width:none; text-wrap:pretty; }
  .facts { margin-top:14px; }
  .facts :global(.numbers) { margin:0; gap:10px clamp(20px,3.6cqi,48px); }
  .facts :global(.numbers b) { font-size:clamp(19px,3.1cqi,27px); }
  .facts :global(.numbers.wordy b) { font-size:16px; }
</style>
