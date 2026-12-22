<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Plus } from "@whimsical-icons/lucide-svelte";
  import { onMount } from "svelte";
  import { finishGesture } from "@whimsical-icons/lucide-svelte/runtime";
  import { useActive, whenActive } from "./activity.svelte.ts";
  import Emote from "./icons/Emote.svelte";
  import { pickerEmoji } from "@repo/shared";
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
  let top = $state(0);
  let left = $state(0);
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
    panel.querySelector("button")?.focus();
  });
</script>
<button type="button" class="away" aria-label="Close emoji picker" onclick={close}></button>
<div popover="manual" class="popover picker" bind:this={panel} style:top={top+"px"} style:left={left+"px"}
  role="dialog" aria-label="Emoji picker"
  out:finishGesture|global
  {@attach feedback(undefined, () => ({ standard: pickerEmoji.length, custom: room.emoji.length }))}>
  <div class="grid">
    {#each pickerEmoji as emoji}
      <button type="button" aria-label={emoji} onclick={()=>pick(emoji)}><Emote {emoji} size={20}/></button>
    {/each}
  </div>
  <hr aria-hidden="true"/>
  {#if room.emoji.length}
    <div class="grid custom" role="group" aria-label="Custom emoji"
      {@attach feedback("CustomEmoji", () => ({ count: room.emoji.length }))}>
      {#each room.emoji as item}
        <button type="button" title={`:${item.name}:`} onclick={()=>pick(`:${item.name}:`)}>
          <Emote src={room.fileUrl(item.key)} emoji={item.name} size={25}/>
        </button>
      {/each}
    </div>
  {/if}
  <button type="button" class="menu-item" onclick={add}><Plus size={15}/>Add custom emoji</button>
</div>
<style>
  .picker { position:fixed; z-index:31; padding:9px; width:min(301px,96vw); max-height:min(370px,70dvh); overflow:auto; }
  .away { position:fixed; inset:0; z-index:30; cursor:default; }
  .grid { display:grid; grid-template-columns:repeat(8,1fr); }
  .grid button { display:grid; place-items:center; font-size:20px; padding:3px; border-radius:6px; aspect-ratio:1; }
  .grid button:hover { background:var(--soft); }
  .custom { margin-bottom:5px; }
</style>
