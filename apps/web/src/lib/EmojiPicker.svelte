<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Plus } from "@lucide/svelte";
  import { onMount } from "svelte";
  import type { Room } from "./room.svelte.ts";
  let {
    room,
    anchor,
    pick,
    add,
    close,
  }: { room: Room; anchor: DOMRect; pick: (emoji: string) => void; add: () => void; close: () => void } = $props();
  const supported = [
    "👍",
    "❤️",
    "😂",
    "🎉",
    "🔥",
    "👀",
    "✅",
    "🙏",
    "🙌",
    "🤔",
    "💯",
    "💡",
    "😊",
    "🚀",
    "😍",
    "✨",
    "🫶",
    "🤝",
    "😄",
    "🥳",
    "💚",
    "😅",
    "😭",
    "🤣",
    "👋",
    "😎",
    "😮",
    "🥰",
    "🤞",
    "🌱",
    "👎",
    "📌",
    "☕",
    "⚡",
    "💪",
    "👏",
    "🙃",
    "🤯",
    "🧡",
    "🫠",
    "🗓️",
    "⏳",
    "🏆",
    "💬",
    "🛠️",
    "🤖",
    "⭐",
    "📝",
  ];
  let panel: HTMLDivElement;
  let top = $state(0);
  let left = $state(0);
  onMount(() => {
    panel.showPopover?.();
    const { width, height } = panel.getBoundingClientRect();
    left = Math.max(10, Math.min(innerWidth - width - 10, anchor.right - width + 8));
    top = anchor.top - height > 16 ? anchor.top - height - 6 : Math.min(innerHeight - height - 10, anchor.bottom + 5);
    panel.querySelector("button")?.focus();
  });
</script>
<svelte:document onkeydown={e=>{if (!e.defaultPrevented && e.key==="Escape"){close();e.preventDefault();}}}/>
<button type="button" class="away" aria-label="Close emoji picker" onclick={close}></button>
<div popover="manual" class="popover picker" bind:this={panel} style:top={top+"px"} style:left={left+"px"}
  role="dialog" aria-label="Emoji picker"
  {@attach feedback(undefined, () => ({ standard: supported.length, custom: room.emoji.length }))}>
  <div class="grid">
    {#each supported as emoji}
      <button type="button" aria-label={emoji} onclick={()=>pick(emoji)}>{emoji}</button>
    {/each}
  </div>
  <hr aria-hidden="true"/>
  {#if room.emoji.length}
    <div class="grid custom" role="group" aria-label="Custom emoji"
      {@attach feedback("CustomEmoji", () => ({ count: room.emoji.length }))}>
      {#each room.emoji as item}
        <button type="button" title={`:${item.name}:`} onclick={()=>pick(`:${item.name}:`)}>
          <img src={room.fileUrl(item.key)} alt={item.name}/>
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
  @media(hover:hover) and (prefers-reduced-motion:no-preference) {
    .grid button:hover { scale:1.14; }
    .grid button:active { scale:.94; transition-duration:60ms; }
  }
  .grid img { width:25px; height:25px; object-fit:contain; }
  .custom { margin-bottom:5px; }
</style>
