<script lang="ts">
  import type { Snippet } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { FileText, Maximize2, Minimize2, X } from "@whimsical-icons/lucide-svelte";
  import { formatRange, type Artifact, type TripDates } from "@repo/shared";
  import ItemIcon from "./ItemIcon.svelte";
  import { pullDown } from "./pullDown.ts";

  // What is open beside a channel: the itinerary and the channel's pages. On a phone it is also the handle that pulls the drawer down.
  let { pages, current, drawer, expanded = $bindable(false), openItinerary, dates, editDates, openPage, close, options }: {
    pages: Artifact[];
    /** The page that is open, or nothing for the itinerary. */
    current?: string;
    drawer: boolean;
    expanded: boolean;
    /** Missing where there is no itinerary to turn to. */
    openItinerary?: () => void;
    dates?: TripDates;
    editDates?: () => void;
    openPage: (page: Artifact) => void;
    close: () => void;
    options?: Snippet;
  } = $props();
</script>

<div class="titlebar" class:drawer {@attach drawer && pullDown(() => close())} {@attach feedback(undefined, () => ({ pages: pages.length, itinerary: !!openItinerary }))}>
  <div class="tabs" role="tablist" aria-label="Itinerary and pages">
    {#if openItinerary}
      <button class="tab" role="tab" aria-selected={!current} class:active={!current} aria-haspopup={editDates ? "dialog" : undefined} onclick={editDates ?? openItinerary}>
        <ItemIcon type="itinerary"/><span>Itinerary</span>
        {#if editDates}<span class="truncate">{dates ? formatRange(dates.start, dates.end) : "Set dates"}</span>{/if}
      </button>
    {/if}
    {#each pages as tab (tab.id)}
      <button class="tab" role="tab" aria-selected={tab.id===current} class:active={tab.id===current} title={tab.title} onclick={()=>openPage(tab)}>
        <FileText size={16}/>
        <span class="truncate">{tab.title}</span>
      </button>
    {/each}
  </div>
  {@render options?.()}
  {#if !drawer}
    <button class="icon" aria-label={expanded?"Restore":"Expand"} onclick={()=>expanded=!expanded}>
      {#if expanded}<Minimize2 size={16} active="selected"/>{:else}<Maximize2 size={16}/>{/if}
    </button>
    <button class="icon" aria-label="Close" onclick={close}><X size={18}/></button>
  {/if}
</div>

<style>
  .titlebar { position:relative; display:flex; align-items:center; padding:0 12px 0 16px; border-bottom:1px solid var(--line); height:var(--header); flex:none; }
  /* The outline belongs to the open tab, so one line closes both. */
  .titlebar:has(+ :global(.outline)) { border-bottom-color:transparent; }
  .titlebar:has(+ :global(.outline)) .tab.active { border-color:transparent; }
  .tabs { overflow:auto; display:flex; flex:1; gap:16px; height:100%; margin-right:9px; scrollbar-width:none; }
  .tab { display:flex; align-items:center; gap:8px; max-width:100%; flex-shrink:0; padding-top:2px; font-weight:550; font-size:13px; letter-spacing:-.01em; color:var(--muted); border-bottom:2px solid transparent; }
  .tab :global(svg) { color:var(--muted); }
  .tab:hover {color:var(--ink);}
  .tab.active { border-color:var(--accent); color:var(--ink); font-weight:620; }
  .tab.active :global(svg) { color:var(--accent); }
  .tab.active span { animation:reveal 140ms var(--ease-out-fast); }
  .drawer, .drawer .tabs, .drawer .tab { touch-action:pan-x; }
  .drawer::before { content:""; position:absolute; top:6px; left:50%; width:38px; height:4px; translate:-50% 0; background:var(--line); }
  @media(max-width:760px) { .titlebar { gap:6px; } }
</style>
