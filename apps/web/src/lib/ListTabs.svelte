<script lang="ts">
  import { tick, untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { Check } from "@whimsical-icons/lucide-svelte";
  import { listStatus, type List } from "@repo/shared";
  import { startReorderDrag, touchHoldDrag } from "./dragOrder.ts";
  import type { Room } from "./room.svelte.ts";

  let { room, lists, current, choose }: { room: Room; lists: List[]; current: List; choose: (list: List) => void } = $props();

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let scroller = $state<HTMLDivElement>();
  let row = $state<HTMLDivElement>();
  let line = $state<{ left: number; width: number }>();
  let more = $state({ left: false, right: false });
  let dragged: (() => boolean) | undefined;
  let announcement = $state("");

  function measure() {
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tab || !scroller) return;
    line = { left: tab.offsetLeft + 6, width: tab.offsetWidth - 12 };
    more = {
      left: scroller.scrollLeft > 1,
      right: scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1,
    };
  }
  $effect(() => {
    void lists;
    void current.id;
    untrack(measure);
  });
  $effect(() => {
    if (!scroller || !row) return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(row);
    return () => observer.disconnect();
  });
  let revealed = false;
  $effect(() => {
    void current.id;
    row?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: revealed && !reduced ? "smooth" : "auto" });
    revealed = true;
  });

  function move(list: List, to: number) {
    const moved = room.moveList(list.id, to);
    if (moved) announcement = `${list.name} moved to position ${moved.position} of ${moved.total}`;
  }
  async function byKey(e: KeyboardEvent, list: List) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const at = lists.indexOf(list);
    const to =
      e.key === "ArrowLeft" ? at - 1 : e.key === "ArrowRight" ? at + 1 : e.key === "Home" ? 0 : e.key === "End" ? lists.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    const target = e.altKey ? list : lists[(to + lists.length) % lists.length];
    if (e.altKey) move(list, to);
    else choose(target);
    await tick();
    document.getElementById("tab-" + target.id)?.focus();
  }
</script>

<div class="scroller" class:left={more.left} class:right={more.right} bind:this={scroller} onscroll={measure}
  {@attach feedback(undefined, () => ({ count: lists.length, current: current.name }))}>
  <div class="track">
    <div class="tabs" role="tablist" aria-label="Lists" bind:this={row} {@attach touchHoldDrag}>
      {#each lists as list (list.id)}
        {@const status = listStatus(list)}
        {@const fresh = room.newItems.some(entry => entry.list.id === list.id)}
        {@const selected = list.id === current.id}
        <button class="tab" role="tab" id={"tab-"+list.id} aria-selected={selected} aria-controls={selected ? "items-"+list.id : undefined}
          tabindex={selected ? 0 : -1} title={status.picked ? `${list.name}: ${status.picked}` : undefined}
          aria-keyshortcuts={lists.length > 1 ? "Alt+ArrowLeft Alt+ArrowRight" : undefined}
          onkeydown={e=>byKey(e,list)}
          onpointerdown={e=>dragged=scroller ? startReorderDrag(e,{ scroller, axis:"x", grip:null, drop:to=>move(list,to) }) : undefined}
          onclick={e=>{if(!(e.detail && dragged?.())) choose(list);}}>
          <span class="name" data-name={list.name}><span>{list.name}</span></span>
          {#if status.picked}<span class="mark settled" role="img" aria-label="Picked"><Check size={13}/></span>
          {:else}<span class="mark" class:settled={status.settled}>{status.text}</span>{/if}
          {#if fresh}<span class="fresh" role="img" aria-label="New items"></span>{/if}
        </button>
      {/each}
    </div>
    {#if line}<span class="line" aria-hidden="true" style:width={line.width+"px"} style:translate={line.left+"px 0"}></span>{/if}
  </div>
  <span class="sr-only" role="status">{announcement}</span>
</div>

<style>
  .scroller {
    --start:0px; --end:0px; position:relative; flex:0 1 auto; min-width:0; align-self:stretch; overflow:auto hidden;
    overscroll-behavior-x:contain; scrollbar-width:none; scroll-padding-inline:32px;
    mask-image:linear-gradient(to right, transparent, #000 var(--start), #000 calc(100% - var(--end)), transparent);
  }
  .scroller.left { --start:32px; }
  .scroller.right { --end:32px; }
  .track { position:relative; width:max-content; min-width:min-content; max-width:100%; height:100%; }
  .tabs { display:flex; gap:10px; margin-left:-6px; height:100%; }
  .tab {
    position:relative; display:flex; align-items:center; gap:7px; flex:0 1 auto; padding:0 6px; outline-offset:-4px; border-radius:8px;
    color:var(--muted); font-family:var(--display); font-size:17px; font-weight:500; letter-spacing:-.02em; line-height:1.2;
    user-select:none; -webkit-user-select:none; -webkit-touch-callout:none;
  }
  /* Names show in full while the row has room. The hidden copy sets how far one may shrink before the row scrolls. */
  .name { --shortest:210px; display:grid; }
  .name::before { content:attr(data-name); grid-area:1/1; height:0; max-width:var(--shortest); overflow:clip; visibility:hidden; white-space:nowrap; }
  .name > span { grid-area:1/1; min-width:0; overflow:hidden; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:1; line-clamp:1; word-break:break-all; text-align:left; }
  .mark { flex:none; }
  .tab:hover { color:var(--dim); }
  .tab[aria-selected="true"] { color:var(--ink); }
  .tab:global([data-dragging]) { z-index:1; background:var(--surface); color:var(--ink); cursor:grabbing; }
  .mark { display:inline-flex; color:var(--muted); font-family:var(--font); font-size:11.5px; font-weight:520; letter-spacing:0; font-variant-numeric:tabular-nums; }
  .mark.settled { color:var(--accent); }
  .fresh { width:6px; height:6px; flex:none; border-radius:50%; background:var(--accent); }
  .line {
    position:absolute; left:0; bottom:0; height:2px; border-radius:2px 2px 0 0; background:var(--accent); pointer-events:none;
    transition:translate 190ms var(--ease-out-fast), width 190ms var(--ease-out-fast), opacity 100ms;
  }
  .tabs:has(:global([data-dragging])) + .line { opacity:0; }
  @media(prefers-reduced-motion:no-preference) {
    .tab:active .name { scale:.97; }
    .name { transition:scale 155ms var(--ease-settle); }
    .tabs:has(:global([data-dragging])) .tab:not(:global([data-dragging])) { transition:translate 140ms var(--ease-settle); }
  }
  @media(max-width:760px) { .scroller { scroll-padding-inline:14px; } .scroller.left { --start:18px; } .scroller.right { --end:18px; } .tabs { gap:6px; } .name { --shortest:158px; } }
</style>
