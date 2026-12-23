<script lang="ts">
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
  // --gutter-start and --gutter-end.
  let { text, room, article = false, place = {} }: { text: string; room: Room; article?: boolean; place?: Place } = $props();
  const parts = $derived(parseDoc(text).parts);
  // A page that is one piece of HTML gets the whole page. `Pages` shows that one itself.
  const key = (part: Part, i: number) => (part.kind === "poll" && part.id) || (part.kind === "html" && part.key) || `${i}:${part.kind}`;
</script>

<div class="document" class:article>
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
  {/each}
</div>

<style>
  .document { min-width:0; }
  /* Blocks run to both edges of the pane. What they hold lines up with the text through the same two gutters. */
  /* Pictures reach the edge of a pane, but stop with the text on a page much wider than it. --spare is what they leave free. */
  .block { --spare:min(var(--gutter-end,0px), max(0px, (var(--gutter-end,0px) - 40px) * 999)); margin-inline:calc(-1 * var(--gutter-start,0px)) calc(-1 * var(--gutter-end,0px)); container:block / inline-size; }
  .document:not(.article) .block { margin-block:10px; }
  .document:not(.article) > .block:first-child { margin-top:4px; }
  .document:not(.article) > .block:last-child { margin-bottom:2px; }
  .article .block { margin-block:26px; }
  .article .block.first { margin-top:0; }
</style>
