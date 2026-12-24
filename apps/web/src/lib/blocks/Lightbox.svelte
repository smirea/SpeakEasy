<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { BlockHost } from "./host.ts";

  // Pictures at full size. Swiping or the arrow keys go to the next one, a double tap or click zooms in, and Escape or
  // pulling down closes.
  let { room, photos, start = 0, close, cover }: {
    room: Pick<BlockHost, "photo">;
    photos: { src: string; alt?: string }[];
    start?: number;
    close: () => void;
    /** Makes a picture the item's cover. Anyone can. */
    cover?: { current?: string; set: (src: string) => void };
  } = $props();
  let dialog: HTMLDialogElement, track = $state<HTMLDivElement>();
  // svelte-ignore state_referenced_locally
  let at = $state(start), zoomed = $state(false), origin = $state("50% 50%"), pull = $state(0), pulling = false, down: PointerEvent | undefined;
  onMount(() => {
    dialog.showModal();
    track?.scrollTo({ left: start * track.clientWidth, behavior: "instant" });
    return () => dialog.close();
  });
  const go = (to: number) => track?.scrollTo({ left: Math.max(0, Math.min(photos.length - 1, to)) * track.clientWidth, behavior: "smooth" });
  function scrolled() {
    // A scroll event can still arrive after closing, when the track is gone or has no width.
    if (!track?.clientWidth) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next === at) return;
    at = next;
    zoomed = false;
  }
  function zoom(event: MouseEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    origin = `${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`;
    zoomed = !zoomed;
  }
  function move(event: PointerEvent) {
    if (!down || zoomed || down.pointerId !== event.pointerId) return;
    const x = Math.abs(event.clientX - down.clientX), y = event.clientY - down.clientY;
    if (!pulling && y > 14 && y > x * 1.6) pulling = true;
    if (pulling) pull = Math.max(0, y);
  }
  function release() {
    if (pull > 110) close();
    pull = 0;
    pulling = false;
    down = undefined;
  }
</script>

<dialog bind:this={dialog} aria-label="Photos" oncancel={event => { event.preventDefault(); close(); }}
  onkeydown={event => { if (event.key === "ArrowRight") go(at + 1); else if (event.key === "ArrowLeft") go(at - 1); else return; event.preventDefault(); }}
  style:--pull={pull + "px"} style:--fade={Math.max(0.35, 1 - pull / 420)}
  {@attach feedback(undefined, () => ({ count: photos.length, at, zoomed }))}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="track" class:zoomed class:several={photos.length > 1} bind:this={track} onscroll={scrolled}
    onpointerdown={event => (down = event)} onpointermove={move} onpointerup={release} onpointercancel={release}>
    {#each photos as photo, i (i)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="frame" onclick={event => { if (event.target === event.currentTarget) close(); }}>
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <img src={room.photo(photo.src)} alt={photo.alt ?? ""} loading={Math.abs(i - at) < 2 ? "eager" : "lazy"} draggable="false" class:zoomed={zoomed && i === at} style:transform-origin={origin} ondblclick={zoom}/>
      </div>
    {/each}
  </div>
  <header>
    <span>{photos.length > 1 ? `${at + 1} of ${photos.length}` : ""}</span>
    {#if cover}
      {@const src = photos[at]?.src}
      {#if cover.current === src}<span class="is">Cover photo</span>{:else}<button class="cover" onclick={() => cover.set(src)}>Use as cover</button>{/if}
    {/if}
    <button class="close" aria-label="Close" onclick={close}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
  </header>
  {#if photos[at]?.alt}<p class:above={photos.length > 1}>{photos[at].alt}</p>{/if}
  {#if photos.length > 1}
    <div class="rail">
      {#each photos as photo, i (i)}
        <button class:on={i === at} aria-label={`Photo ${i + 1}`} onclick={() => go(i)} {@attach node => { if (i === at) node.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); }}><img src={room.photo(photo.src)} alt="" loading="lazy"/></button>
      {/each}
    </div>
  {/if}
  {#if photos.length > 1}
    {#each [-1, 1] as const as direction (direction)}
      <button class="arrow" class:next={direction === 1} aria-label={direction === 1 ? "Next" : "Previous"} disabled={direction === 1 ? at === photos.length - 1 : !at} onclick={() => go(at + direction)}>
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={direction === 1 ? "m9 18 6-6-6-6" : "m15 18-6-6 6-6"}/></svg>
      </button>
    {/each}
  {/if}
</dialog>

<style>
  dialog { position:fixed; inset:0; width:100%; height:100%; max-width:none; max-height:none; padding:0; border:0; background:none; color:#fff; overflow:hidden; }
  dialog::backdrop { background:rgb(8 7 8 / var(--fade,1)); }
  .track { display:flex; width:100%; height:100%; overflow-x:auto; overflow-y:hidden; scroll-snap-type:x mandatory; scrollbar-width:none; overscroll-behavior:contain; touch-action:pan-x pinch-zoom; }
  .several { --tall:calc(100dvh - 160px); }
  .track.zoomed { overflow:hidden; }
  .frame { flex:none; display:grid; place-items:center; width:100%; height:100%; overflow:auto; scroll-snap-align:center; scroll-snap-stop:always; scrollbar-width:none; }
  img { max-width:100%; max-height:var(--tall,100dvh); width:auto; height:auto; object-fit:contain; translate:0 var(--pull); transition:transform 190ms var(--ease-out-fast); cursor:zoom-in; user-select:none; }
  img.zoomed { transform:scale(2.4); cursor:zoom-out; }
  header { position:absolute; inset:0 0 auto; display:flex; align-items:center; gap:16px; padding:calc(env(safe-area-inset-top) + 10px) 14px 26px 18px; background:linear-gradient(#000a,#0000); font-size:13px; font-variant-numeric:tabular-nums; pointer-events:none; }
  header span { flex:1; }
  header button { pointer-events:auto; }
  .cover { font-weight:560; }
  .cover { color:var(--accent); }
  .cover:hover { text-decoration:underline; }
  header .is { flex:none; opacity:.7; }
  .close { display:grid; place-items:center; width:40px; height:40px; }
  p { position:absolute; inset:auto 0 0; margin:0; padding:34px 18px calc(env(safe-area-inset-bottom) + 16px); background:linear-gradient(#0000,#000b); font-size:14px; text-align:center; pointer-events:none; }
  p.above { bottom:calc(env(safe-area-inset-bottom) + 54px); }
  .rail { position:absolute; inset:auto 0 0; display:flex; gap:2px; width:max-content; max-width:100%; margin-inline:auto; padding-bottom:env(safe-area-inset-bottom); overflow-x:auto; scrollbar-width:none; }
  .rail button { flex:none; width:66px; height:50px; opacity:.5; transition:opacity 120ms; }
  .rail :is(button:hover, .on) { opacity:1; }
  .rail .on { box-shadow:inset 0 -3px 0 var(--accent); }
  .rail img { position:relative; z-index:-1; width:100%; height:100%; max-height:none; object-fit:cover; translate:none; cursor:pointer; }
  .arrow { position:absolute; top:calc(50% - 40px); left:0; display:none; place-items:center; width:58px; height:80px; opacity:.75; }
  .arrow.next { left:auto; right:0; }
  .arrow:disabled { opacity:0; }
  .arrow:hover { opacity:1; }
  @media(hover:hover) { .arrow { display:grid; } }
</style>
