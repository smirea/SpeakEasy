<script lang="ts">
  import type { Snippet } from "svelte";
  import { layoutPage, parseDoc, type Part } from "@repo/shared";
  import RichText from "../RichText.svelte";
  import type { Room } from "../room.svelte.ts";
  import Chart from "./Chart.svelte";
  import type { Place } from "./host.ts";
  import HtmlBlock from "./HtmlBlock.svelte";
  import Items from "./Items.svelte";
  import Opening from "./Opening.svelte";
  import Photos from "./Photos.svelte";
  import Poll from "./Poll.svelte";

  // A message or page: its prose, and each block as something live. The parent says how far blocks reach past the text with
  // --gutter-start and --gutter-end. A page opens on its picture and goes on in sections.
  let { text, room, article = false, place = {}, byline }: { text: string; room: Room; article?: boolean; place?: Place; byline?: Snippet } = $props();
  const parts = $derived(parseDoc(text).parts);
  const page = $derived(article ? layoutPage(parts) : undefined);
  // A page that is one piece of HTML gets the whole page. `Pages` shows that one itself.
  const key = (part: Part, i: number | string) => (part.kind === "poll" && part.id) || (part.kind === "html" && part.key) || `${i}:${part.kind}`;
</script>

{#snippet show(part: Part)}
  {#if part.kind === "text"}
    <RichText text={part.text} {room} {article} scope={place.page?.id}/>
  {:else}
    <div class="block {part.kind}">
      {#if part.kind === "items"}<Items {part} {room} {article}/>
      {:else if part.kind === "photos"}<Photos photos={part.photos} {room}/>
      {:else if part.kind === "poll"}<Poll {part} {room}/>
      {:else if part.kind === "chart"}<Chart {part} {room}/>
      {:else}<HtmlBlock {part} {room} {place}/>{/if}
    </div>
  {/if}
{/snippet}

<div class="document" class:article>
  {#if page}
    {#if page.cover}<Opening cover={page.cover} {room} {byline}/>{:else}{@render byline?.()}{/if}
    {#each page.sections as section, s (`${s}:${section.title ?? ""}`)}
      <section class:titled={section.title} class:prose={section.parts.every(({ part }) => part.kind === "text")}>
        {#if section.title}
          <div class="head">
            <RichText text={section.title} {room} article/>
            {#if section.intro}<RichText text={section.intro} {room} article scope={place.page?.id}/>{/if}
          </div>
        {/if}
        <div class="body">{#each section.parts as { part, index }, i (key(part, `${index}.${i}`))}{@render show(part)}{/each}</div>
      </section>
    {/each}
  {:else}
    {#each parts as part, i (key(part, i))}{@render show(part)}{/each}
  {/if}
</div>

<style>
  .document { min-width:0; }
  /* A block's box runs to both edges of the pane, so what scrolls sideways can pass through them. At rest everything lines up with the text through the two gutters. */
  .block { margin-inline:calc(-1 * var(--gutter-start,0px)) calc(-1 * var(--gutter-end,0px)); container:block / inline-size; }
  /* A phone has no room for the column of faces, so a block takes it. */
  @container block (max-width:560px) { .document:not(.article) > .block > :global(*) { --gutter-start:14px; --gutter-end:14px; } }
  .document:not(.article) .block { margin-block:10px; }
  /* Clear of the author's picture. */
  .document:not(.article) > .block:first-child { margin-top:20px; }
  .document:not(.article) > .block:last-child { margin-bottom:2px; }
  section { padding-top:20px; }
  .titled { padding-top:36px; }
  .head { margin-bottom:13px; }
  .head > :global(.rich + .rich) { margin-top:7px; }
  .body { min-width:0; }
  .article .block { margin-block:16px; }
  .article .body > :global(:first-child) { margin-top:0; }
  .article .body > :global(:last-child) { margin-bottom:0; }
  /* With room for both, a heading stands beside its words. Pictures, maps and tables below take the whole width. */
  @container page (min-width:1020px) {
    .titled { padding-top:48px; }
    .head, .prose.titled { display:grid; grid-template-columns:minmax(220px,26%) minmax(0,1fr); column-gap:44px; align-items:baseline; }
    .head { margin-bottom:18px; }
    .head > :global(.rich + .rich) { margin-top:0; }
    .prose > .head { grid-column:1 / -1; }
    .prose > .body { grid-column:2; --gutter-start:0px; }
    .prose > .head:not(:has(> :global(.rich + .rich))) { grid-area:1 / 1; }
  }
</style>
