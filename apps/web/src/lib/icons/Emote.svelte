<script lang="ts">
  import { react } from "./emoji.ts";

  let { emoji, src, size }: { emoji: string; src?: string; size: number } = $props();
</script>

<span class="emote" style:font-size={size+"px"} {@attach react(emoji)}>
  {#if src}<img {src} alt={emoji}/>{:else}<span>{emoji}</span>{/if}
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round"><path vector-effect="non-scaling-stroke"/></svg>
</span>

<style>
  .emote { display:inline-grid; position:relative; line-height:1; place-items:center; pointer-events:none; }
  img { width:1em; height:1em; object-fit:contain; }
  svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; color:color-mix(in srgb,var(--accent),var(--ink) 26%); }
  path { stroke-width:clamp(1.1px,.085em,1.7px); }
</style>
