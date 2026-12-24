<script lang="ts">
  import { itemMapUrl, type ListItem } from "@repo/shared";
  import { touchTip } from "../touchTip.ts";
  import type { BlockHost } from "./host.ts";

  // What people do with a place without opening it, in one row on its picture.
  let { room, item, suggestion }: {
    room: BlockHost;
    item: ListItem;
    /** On a list, an agent's idea waits for a yes or no. */
    suggestion?: { keep: () => void; dismiss: () => void };
  } = $props();
  const map = $derived(itemMapUrl(item));
  const picked = $derived(item.state === "pick");
</script>

{#snippet draw(path: string)}<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html path}</svg>{/snippet}

<div class="actions">
  {#if item.suggested && suggestion}
    <button class="first" onclick={suggestion.keep}>Keep</button><button onclick={suggestion.dismiss}>Dismiss</button>
  {:else}
    {#if !item.suggested}<button class="bare" class:on={picked} aria-label={picked ? "Picked" : "Pick"} title={picked ? "Picked" : "Pick"} aria-pressed={picked} {@attach touchTip}
      onclick={() => room.setItemState(item, picked ? "idea" : "pick")}>{@render draw('<path d="m5 12.5 4.5 4.5L19 7.5"/>')}</button>{/if}
    {#if room.plan}<button class="bare" aria-label="Plan" title="Plan" {@attach touchTip} onclick={() => room.plan?.(item)}>{@render draw('<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4"/><path d="M12 13.5v5M9.5 16h5"/>')}</button>{/if}
  {/if}
  {#if map}<a class="bare" aria-label="Open in Maps" title="Open in Maps" href={map} target="_blank" rel="noopener noreferrer" {@attach touchTip}>{@render draw('<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>')}</a>{/if}
</div>

<style>
  .actions { display:flex; width:max-content; height:38px; font-size:12.5px; font-weight:620; }
  button, a { display:flex; align-items:center; justify-content:center; gap:6px; min-width:38px; padding:0 9px; color:inherit; transition:background-color 110ms, color 110ms; }
  .bare { padding:0; }
  :is(button, a):hover, .first { color:var(--accent); }
  .on, .on:hover { background:var(--accent); color:var(--accent-ink); }
  :is(button, a):active :global(svg) { scale:.86; }
</style>
