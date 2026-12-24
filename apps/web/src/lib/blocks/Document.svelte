<script lang="ts">
  import type { Snippet } from "svelte";
  import { parseDoc, type Part } from "@repo/shared";
  import RichText from "../RichText.svelte";
  import type { Room } from "../room.svelte.ts";
  import Chart from "./Chart.svelte";
  import type { Place } from "./host.ts";
  import HtmlBlock from "./HtmlBlock.svelte";
  import Items from "./Items.svelte";
  import Photos from "./Photos.svelte";
  import Poll from "./Poll.svelte";

  // A message or page: its prose, and each block as something live. The parent says how far blocks reach past the text with
  // --gutter-start and --gutter-end. The byline stands under a picture a page opens with.
  let { text, room, article = false, place = {}, byline }: { text: string; room: Room; article?: boolean; place?: Place; byline?: Snippet } = $props();
  const parts = $derived(parseDoc(text).parts);
  // A page that is one piece of HTML gets the whole page. `Pages` shows that one itself.
  const key = (part: Part, i: number) => (part.kind === "poll" && part.id) || (part.kind === "html" && part.key) || `${i}:${part.kind}`;
</script>

<div class="document" class:article>
  {#if parts[0]?.kind !== "photos"}{@render byline?.()}{/if}
  {#each parts as part, i (key(part, i))}
    {#if part.kind === "text"}
      <RichText text={part.text} {room} {article} scope={place.page?.id}/>
    {:else}
      <div class="block {part.kind}" class:first={article && !i}>
        {#if part.kind === "items"}<Items {part} {room} {article}/>
        {:else if part.kind === "photos"}<Photos photos={part.photos} {room} lead={article && !i}/>
        {:else if part.kind === "poll"}<Poll {part} {room}/>
        {:else if part.kind === "chart"}<Chart {part} {room}/>
        {:else}<HtmlBlock {part} {room} {place}/>{/if}
      </div>
    {/if}
    {#if !i && part.kind === "photos"}{@render byline?.()}{/if}
  {/each}
</div>

<style>
  .document { min-width:0; }
  /* Blocks run to both edges of the pane. What they hold lines up with the text through the same two gutters. */
  .block { margin-inline:calc(-1 * var(--gutter-start,0px)) calc(-1 * var(--gutter-end,0px)); container:block / inline-size; }
  /* Pictures reach both edges of a pane, but stop with the words on a page much wider than them. --open and --spare are what they leave free. */
  .block > :global(*) { --open:min(var(--gutter-start,0px), max(0px, (var(--gutter-start,0px) - 110px) * 999)); --spare:min(var(--gutter-end,0px), max(0px, (var(--gutter-end,0px) - 110px) * 999)); }
  /* A phone has no room for the column of faces, so a block takes it. */
  @container block (max-width:560px) { .document:not(.article) > .block > :global(*) { --gutter-start:14px; --gutter-end:14px; } }
  .document:not(.article) .block { margin-block:10px; }
  /* Clear of the author's picture. */
  .document:not(.article) > .block:first-child { margin-top:20px; }
  .document:not(.article) > .block:last-child { margin-bottom:2px; }
  .article .block { margin-block:18px; }
  .article .block.first { margin-top:0; }
  .article > .first + :global(.byline) { margin-top:-6px; }
</style>
