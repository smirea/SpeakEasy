<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Plus } from "@whimsical-icons/lucide-svelte";
  import { onMount } from "svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import Emote from "./icons/Emote.svelte";
  import { pickerEmoji } from "@repo/shared";
  import { searchEmoji, slugForEmoji } from "@repo/shared/emoji";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    anchor,
    pick,
    add,
    close,
  }: { room: Room; anchor: DOMRect; pick: (emoji: string) => void; add: () => void; close: () => void } = $props();
  const isActive = useActive();
  let panel: HTMLDivElement;
  let searchInput: HTMLInputElement;
  let query = $state("");
  let top = $state(0);
  let left = $state(0);

  const trimmed = $derived(query.trim());
  const matches = $derived(trimmed ? searchEmoji(trimmed, room.emoji, 64) : []);

  $effect(() => {
    if (!isActive()) close();
  });
  whenActive(document, "keydown", e => {
    if (!e.defaultPrevented && e.key === "Escape") {
      close();
      e.preventDefault();
    }
  });
  onMount(() => {
    try {
      if (panel.showPopover && !panel.matches(":popover-open")) panel.showPopover();
    } catch {
      panel.removeAttribute("popover");
    }
    const { width, height } = panel.getBoundingClientRect();
    left = Math.max(10, Math.min(innerWidth - width - 10, anchor.right - width + 8));
    top = Math.max(10, anchor.top - height > 16 ? anchor.top - height - 6 : Math.min(innerHeight - height - 10, anchor.bottom + 5));
    // Avoid popping the software keyboard over the grid on touch devices.
    if (matchMedia("(pointer: fine)").matches) searchInput?.focus();
    else panel.querySelector("button")?.focus();
  });

  function onSearchKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && matches.length) {
      e.preventDefault();
      const first = matches[0]!;
      pick(first.kind === "custom" ? `:${first.slug}:` : first.emoji);
    }
  }
</script>

<button type="button" class="away" aria-label="Close emoji picker" onclick={close}></button>
<div popover="manual" class="popover picker" bind:this={panel} style:top={top+"px"} style:left={left+"px"}
  role="dialog" aria-label="Emoji picker"
  out:finishGesture|global
  {@attach feedback(undefined, () => ({ standard: pickerEmoji.length, custom: room.emoji.length, searching: !!trimmed }))}>
  <label class="search">
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
    </svg>
    <input
      bind:this={searchInput}
      bind:value={query}
      type="search"
      placeholder="Search emoji…"
      aria-label="Search emoji"
      onkeydown={onSearchKeydown}
    />
  </label>
  {#if trimmed}
    {#if matches.length}
      <div class="grid" role="group" aria-label="Matching emoji">
        {#each matches as item (`${item.kind}:${item.slug}`)}
          {#if item.kind === "custom"}
            <button type="button" title={`:${item.slug}:`} aria-label={`:${item.slug}:`} onclick={() => pick(`:${item.slug}:`)}>
              <Emote src={room.fileUrl(item.key)} emoji={item.slug} size={24}/>
            </button>
          {:else}
            <button type="button" title={`:${item.slug}:`} aria-label={`:${item.slug}:`} onclick={() => pick(item.emoji)}>
              <Emote emoji={item.emoji} size={20}/>
            </button>
          {/if}
        {/each}
      </div>
    {:else}
      <p class="empty muted">No matching emoji</p>
    {/if}
  {:else}
    <div class="grid">
      {#each pickerEmoji as emoji}
        {@const slug = slugForEmoji(emoji)}
        <button type="button" title={slug ? `:${slug}:` : undefined} aria-label={slug ? `:${slug}:` : emoji} onclick={() => pick(emoji)}>
          <Emote {emoji} size={20}/>
        </button>
      {/each}
    </div>
    <hr aria-hidden="true"/>
    {#if room.emoji.length}
      <div class="grid custom" role="group" aria-label="Custom emoji"
        {@attach feedback("CustomEmoji", () => ({ count: room.emoji.length }))}>
        {#each room.emoji as item}
          <button type="button" title={`:${item.name}:`} aria-label={`:${item.name}:`} onclick={() => pick(`:${item.name}:`)}>
            <Emote src={room.fileUrl(item.key)} emoji={item.name} size={25}/>
          </button>
        {/each}
      </div>
    {/if}
    <button type="button" class="menu-item" onclick={add}><Plus size={15}/>Add custom emoji</button>
  {/if}
</div>

<style>
  .picker { position:fixed; z-index:31; padding:9px; width:min(301px,96vw); max-height:min(390px,72dvh); overflow:auto; }
  .away { position:fixed; inset:0; z-index:30; cursor:default; }
  .search {
    display:flex; align-items:center; gap:7px; padding:6px 9px; margin-bottom:7px;
    border:1px solid var(--edge); border-radius:8px; background:var(--soft); color:var(--muted);
    transition:border-color 120ms, background-color 120ms;
  }
  .search:focus-within { border-color:var(--accent); background:var(--surface); }
  .search input { flex:1; min-width:0; border:0; outline:none; font-size:13px; color:var(--ink); background:transparent; }
  .grid { display:grid; grid-template-columns:repeat(8,1fr); }
  .grid button { display:grid; place-items:center; font-size:20px; padding:3px; border-radius:6px; aspect-ratio:1; }
  .grid button:hover { background:var(--soft); }
  .custom { margin-bottom:5px; }
  .empty { padding:18px 8px; text-align:center; font-size:12.5px; }
  @media (max-width:760px) {
    .search input { font-size:16px; }
  }
</style>
