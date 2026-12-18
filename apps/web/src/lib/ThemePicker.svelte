<script lang="ts">
  import { Pause, Play } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { onDestroy } from "svelte";
  import { chooseTheme, theme, themes } from "./theme.svelte.ts";

  let { slideshow = false, busy = false }: { slideshow?: boolean; busy?: boolean } = $props();
  let rotation = $state<"playing" | "paused" | "selected">("playing");
  let hidden = $state(document.hidden);
  const animate = $derived(slideshow && !prefersReducedMotion.current);
  const playing = $derived(rotation === "playing");

  function advance() {
    if (!playing || !animate) return;
    const index = themes.findIndex(item => item.id === theme.current.id);
    theme.preview = themes[(index + 1) % themes.length];
  }

  onDestroy(() => {
    if (slideshow) theme.preview = null;
  });
</script>

<svelte:document onvisibilitychange={()=>hidden=document.hidden}/>

<div class="choices" class:compact={!slideshow} role="group" aria-label="Theme"
  {@attach feedback(undefined, () => ({ theme:theme.current.id, slideshow }))}>
  {#each themes as item (item.id)}
    {@const active = theme.current.id === item.id}
    <button class="choice" type="button" aria-pressed={active} aria-label={item.description}
      onclick={()=>{rotation="selected";chooseTheme(item);}}>
      <img src={`/themes/${item.id}.webp`} alt="" style:object-position={"center " + item.focus}/>
      {#if active && animate && rotation !== "selected"}
        <span class="track" aria-hidden="true">
          <span class:paused={!playing || hidden || busy} onanimationend={advance}></span>
        </span>
      {/if}
    </button>
  {/each}
  {#if animate}
    <button class="icon" type="button" aria-label={playing ? "Pause theme rotation" : "Play theme rotation"}
      onclick={()=>rotation=playing ? "paused" : "playing"}>
      {#if playing}<Pause size={15} fill="currentColor"/>{:else}<Play size={15} fill="currentColor"/>{/if}
    </button>
  {/if}
</div>

<style>
  .choices { display:flex; align-items:center; gap:clamp(8px, 1vw, 12px); }
  .choice { position:relative; flex:1; min-width:0; height:clamp(50px, 8dvh, 74px); border-radius:10px; background:var(--soft);
    transition:box-shadow 160ms, scale 155ms var(--ease-settle), translate 150ms var(--ease-out-fast); }
  img { width:100%; height:100%; object-fit:cover; border-radius:inherit; opacity:.72; transition:opacity 180ms; }
  .choice:hover img,.choice[aria-pressed=true] img { opacity:1; }
  .choice[aria-pressed=true] { box-shadow:0 0 0 2px var(--surface), 0 0 0 4px var(--accent); }
  .choice:focus-visible { outline-offset:6px; }
  .choice:active { scale:.94; }
  .compact { gap:8px; padding:4px 8px 9px; }
  .compact .choice { border-radius:7px; height:auto; aspect-ratio:4/5; max-height:64px; }
  .track { position:absolute; bottom:-13px; inset-inline:0; height:3px; border-radius:4px; overflow:hidden; background:var(--edge); }
  .track span { display:block; height:100%; background:var(--accent); transform-origin:left; animation:progress 8s linear forwards; }
  .track .paused { animation-play-state:paused; }
  @keyframes progress { from { transform:scaleX(0); } to { transform:scaleX(1); } }
  @media(hover:hover) { .choice:hover { translate:0 -2px; } }
  @media(max-width:720px) { .choice { height:clamp(46px, 7.5dvh, 64px); } }
</style>
