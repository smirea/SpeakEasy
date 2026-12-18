<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { prefersReducedMotion } from "svelte/motion";
  import { onDestroy } from "svelte";
  import { chooseTheme, theme, themes } from "./theme.svelte.ts";

  let { slideshow = false, busy = false }: { slideshow?: boolean; busy?: boolean } = $props();
  let selected = $state(false);
  let hidden = $state(document.hidden);
  const playing = $derived(slideshow && !selected && !prefersReducedMotion.current);

  function advance() {
    if (playing) theme.preview = themes[(theme.index + 1) % themes.length];
  }

  onDestroy(() => {
    if (slideshow) theme.preview = null;
  });
</script>

<svelte:document onvisibilitychange={()=>hidden=document.hidden}/>

<div class="choices" class:compact={!slideshow} role="group" aria-label="Theme"
  {@attach feedback(undefined, () => ({ theme:theme.current.id, slideshow }))}>
  {#each themes as item (item.id)}
    <button class="choice" type="button" aria-pressed={theme.current.id===item.id} aria-label={item.description}
      onclick={()=>{selected=true;chooseTheme(item);}}>
      <img src={`/themes/${item.id}.webp`} alt="" style:object-position={"center " + item.focus}/>
    </button>
  {/each}
  {#if playing}
    <div class="track" aria-hidden="true">
      {#key theme.current.id}
        <span class:paused={hidden || busy} style:--start={theme.index/themes.length}
          style:--end={(theme.index+1)/themes.length} onanimationend={advance}></span>
      {/key}
    </div>
  {/if}
</div>

<style>
  .choices {
    position:relative; display:flex; flex:none; align-items:center; gap:clamp(9px,1vw,16px);
    width:min(100%,560px); margin-inline:auto; padding:8px 0 16px;
  }
  .choice {
    flex:1; min-width:0; aspect-ratio:4/5; max-height:21dvh; border-radius:12px; overflow:hidden;
    transition:scale 170ms var(--ease-settle), translate 180ms var(--ease-out-fast);
  }
  img {
    width:100%; height:100%; object-fit:cover; opacity:.58;
    transition:opacity 180ms, transform 280ms var(--ease-out-fast);
  }
  .choice[aria-pressed=true] { translate:0 -4px; }
  .choice[aria-pressed=true] img, .choice:focus-visible img { opacity:1; }
  .choice:active { scale:.94; }
  .compact { gap:8px; padding:6px 8px 9px; }
  .compact .choice { border-radius:7px; max-height:64px; }
  .compact .choice[aria-pressed=true] { translate:0 -2px; }
  .track {
    position:absolute; bottom:0; inset-inline:0; height:2px; border-radius:2px;
    background:var(--edge); overflow:hidden;
  }
  .track span {
    display:block; height:100%; background:var(--accent); transform-origin:left;
    animation:progress 8s linear forwards;
  }
  .track .paused, .choices:focus-within .track span { animation-play-state:paused; }
  @keyframes progress {
    from { transform:scaleX(var(--start)); }
    to { transform:scaleX(var(--end)); }
  }
  @media(hover:hover) {
    .choices:hover .track span { animation-play-state:paused; }
    .choice:hover img { opacity:1; transform:scale(1.065); }
    .choice:hover { translate:0 -6px; }
    .compact .choice:hover { translate:0 -3px; }
  }
  @media(orientation:portrait), (max-width:650px), (max-height:520px) {
    .choices:not(.compact) { width:100%; padding:0; gap:3px; }
    .choices:not(.compact) .choice {
      height:calc(clamp(48px,7.8dvh,76px) + env(safe-area-inset-bottom) * .5);
      max-height:none; aspect-ratio:auto; border-radius:0; translate:0;
      outline-offset:-3px;
    }
    .choices:not(.compact) .track { height:3px; border-radius:0; background:#07041066; }
    .choice { max-height:13dvh; }
  }
</style>
