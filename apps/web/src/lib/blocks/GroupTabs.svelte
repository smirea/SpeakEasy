<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";

  // Which group a map or a list of days shows. `chosen` is -1 for all of them.
  let { titles, colors, all = false, chosen = $bindable() }: { titles: string[]; colors?: string[]; all?: boolean; chosen: number } = $props();
</script>

<div class="tabs" role="tablist" {@attach feedback(undefined, () => ({ titles, chosen }))}>
  {#each all ? ["All", ...titles] : titles as title, i (i)}
    {@const index = all ? i - 1 : i}
    <button role="tab" aria-selected={chosen === index} class:on={chosen === index} onclick={() => (chosen = index)}
      {@attach node => {
        // Only this line moves. The page around it may be scrolling.
        const line = node.parentElement!;
        if (chosen === index) line.scrollTo({ left: node.offsetLeft - line.offsetLeft - (line.clientWidth - node.offsetWidth) / 2, behavior: "smooth" });
      }}>
      {#if colors && index >= 0}<i style:background={colors[index]}></i>{/if}{title}
    </button>
  {/each}
</div>

<style>
  .tabs { display:flex; gap:20px; overflow-x:auto; scrollbar-width:none; padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  button { display:flex; align-items:center; gap:7px; flex:none; padding:9px 0 8px; border-bottom:2px solid transparent; color:var(--muted); font-size:12.5px; font-weight:540; white-space:nowrap; }
  button:hover, .on { color:var(--ink); }
  .on { border-color:var(--accent); }
  i { width:8px; height:8px; border-radius:50%; }
</style>
