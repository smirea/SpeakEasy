<script lang="ts">
  import { itemMapUrl, type ListItem } from "@repo/shared";
  import { touchTip } from "../touchTip.ts";
  import type { BlockHost } from "./host.ts";

  // What people do with a place without opening it, in one row.
  let { room, item, suggestion, trash, dumpster }: {
    room: BlockHost;
    item: ListItem;
    /** On a list, an agent's idea waits for a yes or no. */
    suggestion?: { keep: () => void; dismiss: () => void };
    /** Move an active list item into the dumpster at the bottom of the list. */
    trash?: () => void;
    /** Actions for an item already sitting in the dumpster. */
    dumpster?: { restore: () => void; remove: () => void };
  } = $props();
  const map = $derived(itemMapUrl(item));
  const picked = $derived(item.state === "pick");
</script>

{#snippet draw(path: string)}<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html path}</svg>{/snippet}

<div class="actions">
  {#if dumpster}
    <button class="first" aria-label="Restore from dumpster" {@attach touchTip} onclick={dumpster.restore}>Restore</button>
    <button class="bare danger" aria-label="Delete permanently" {@attach touchTip} onclick={dumpster.remove}>{@render draw('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>')}</button>
  {:else if item.suggested && suggestion}
    <button class="first" onclick={suggestion.keep}>Keep</button><button onclick={suggestion.dismiss}>Dismiss</button>
  {:else}
    {#if !item.suggested}<button class="bare" class:on={picked} aria-label={picked ? "Picked" : "Pick"} aria-pressed={picked} {@attach touchTip}
      onclick={() => room.setItemState(item, picked ? "idea" : "pick")}>{@render draw('<path d="m5 12.5 4.5 4.5L19 7.5"/>')}</button>{/if}
    {#if room.plan}<button class="bare" aria-label="Plan a day for it" {@attach touchTip} onclick={() => room.plan?.(item)}>{@render draw('<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4"/><path d="M12 13.5v5M9.5 16h5"/>')}</button>{/if}
    {#if map}<a class="bare" aria-label="Open in Maps" href={map} target="_blank" rel="noopener noreferrer" {@attach touchTip}>{@render draw('<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>')}</a>{/if}
    {#if trash}<button class="bare danger" aria-label="Move to dumpster" {@attach touchTip} onclick={trash}>{@render draw('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>')}</button>{/if}
  {/if}
  {#if !dumpster && item.suggested && suggestion && map}<a class="bare" aria-label="Open in Maps" href={map} target="_blank" rel="noopener noreferrer" {@attach touchTip}>{@render draw('<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>')}</a>{/if}
</div>

<style>
  .actions { display:flex; align-items:center; gap:2px; width:max-content; height:32px; font-size:12.5px; font-weight:620; }
  button, a { display:flex; align-items:center; justify-content:center; gap:6px; min-width:32px; height:100%; padding:0 9px; color:inherit; border-radius:6px; transition:background-color 120ms, color 120ms, scale 150ms var(--ease-settle); }
  .bare { padding:0; }
  svg { flex:none; transition:scale 150ms var(--ease-settle); }
  :is(button, a):hover, .first { color:var(--accent); }
  .danger:hover { color:var(--danger); }
  .on, .on:hover { background:var(--accent); color:var(--accent-ink); }
  :is(button, a):active :global(svg) { scale:.84; }
</style>
