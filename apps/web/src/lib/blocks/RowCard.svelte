<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemLead, itemPhotos, priceChange, type ListItem } from "@repo/shared";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import Lightbox from "./Lightbox.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // Full-row horizontal card for information-dense items (such as apartments or stays):
  // interactive photo slider on the left, complete metrics, notes, extras, actions, and vote bar on the right.
  let {
    room,
    item,
    tag,
    done,
    suggestion,
    trash,
    dumpster,
    onCover,
  }: {
    room: BlockHost;
    item: ListItem;
    tag?: string;
    done?: { on: boolean; toggle: () => void };
    suggestion?: { keep: () => void; dismiss: () => void };
    trash?: () => void;
    dumpster?: { restore: () => void; remove: () => void };
    onCover?: (src: string) => void;
  } = $props();

  let failed = $state<Record<string, boolean>>({});
  let track = $state<HTMLDivElement>();
  let at = $state(0);
  let lightbox = $state<number>();

  const photos = $derived(itemPhotos(item).filter(src => !failed[src]));
  const lead = $derived(itemLead(item, room, memberName(room)));
  const moved = $derived(priceChange(item, room.currency, room.rates));
  const picked = $derived(item.state === "pick");
  const backup = $derived(item.state === "backup");
  const badge = $derived(backup ? "Backup" : picked ? "Picked" : tag);
  const plans = $derived(item.plans ?? []);
  const extras = $derived(item.extras ?? []);

  $effect(() => {
    if (at >= photos.length) at = Math.max(0, photos.length - 1);
  });

  function go(to: number) {
    if (!track || !photos.length) return;
    const clamped = Math.max(0, Math.min(photos.length - 1, to));
    at = clamped;
    track.scrollTo({ left: clamped * track.clientWidth, behavior: "smooth" });
  }

  function onScroll() {
    if (!track || !track.clientWidth) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (next !== at && next >= 0 && next < photos.length) at = next;
  }
</script>

<article class="row-card" class:picked class:done={done?.on} class:trashed={!!dumpster} class:has-photos={photos.length > 0}
  {@attach feedback("ItemRowCard", () => ({ name: item.name, state: item.state, photos: photos.length, photoIndex: at, votes: item.votes }))}>
  {#if photos.length}
    <div class="media" {@attach feedback("PhotoSlider", () => ({ count: photos.length, at }))}>
      <div class="track" bind:this={track} onscroll={onScroll}>
        {#each photos as src, i (src)}
          <div class="slide">
            <button class="photo-btn" type="button" aria-label={`Open ${item.name} photo ${i + 1} of ${photos.length}`} onclick={() => (lightbox = i)}>
              <img src={room.photo(src, i === 0)} alt="" loading={Math.abs(i - at) <= 1 ? "eager" : "lazy"} decoding="async" draggable="false" onerror={() => (failed[src] = true)}/>
            </button>
          </div>
        {/each}
      </div>

      {#if badge}
        <span class="badge" class:accent={picked}>{#if picked}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>{/if}{badge}</span>
      {/if}

      {#if photos.length > 1}
        <button type="button" class="nav prev" aria-label="Previous photo" disabled={at === 0} onclick={() => go(at - 1)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button type="button" class="nav next" aria-label="Next photo" disabled={at === photos.length - 1} onclick={() => go(at + 1)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>
        <div class="dots" role="group" aria-label="Photos">
          {#each photos as src, i (src)}
            <button type="button" class="pip" class:on={i === at} aria-current={i === at ? "true" : undefined} aria-label={`Photo ${i + 1}`} onclick={() => go(i)}></button>
          {/each}
        </div>
        <span class="counter" aria-hidden="true">{at + 1}/{photos.length}</span>
      {/if}
    </div>
  {/if}

  <div class="info">
    <div class="top">
      <div class="head">
        <div class="title-line">
          {#if !photos.length && badge}
            <span class="inline-badge" class:accent={picked}>{badge}</span>
          {/if}
          <button type="button" class="title" onclick={() => room.open(item)}>{item.name}</button>
        </div>
        <div class="controls">
          <Actions {room} {item} {suggestion} {trash} {dumpster}/>
          {#if done}
            <button type="button" class="check" class:on={done.on} role="checkbox" aria-checked={done.on} aria-label={`${item.name}: done`} title={done.on ? "Done" : "Mark as done"} onclick={done.toggle}>
              <span>{#if done.on}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>{/if}</span>
            </button>
          {/if}
        </div>
      </div>

      {#if lead.price || moved || lead.rating || lead.facts.length}
        <div class="meta">
          {#if lead.price}<span class="price">{lead.price}</span>{/if}
          {#if moved}<span class="moved" class:up={moved.up}>{moved.text}</span>{/if}
          {#if lead.rating}<span class="rating"><i>★</i> {lead.rating}{#if lead.reviews}{" "}<small>({lead.reviews})</small>{/if}</span>{/if}
          {#if lead.facts.length}<span class="facts"><Facts facts={lead.facts}/></span>{/if}
        </div>
      {/if}

      {#if plans.length}
        <div class="plans">
          {#each plans as plan (plan.id)}
            <span class="plan" class:confirmed={plan.confirmed}>{plan.confirmed ? "✓ " : ""}{formatPlan(plan)}</span>
          {/each}
        </div>
      {/if}

      {#if item.note}
        <p class="note"><UnitText {room} text={item.note}/></p>
      {/if}
      {#if item.summary && item.summary !== item.note}
        <p class="summary" class:primary-desc={!item.note}>{item.summary}</p>
      {:else if !item.note && item.compactDescription}
        <p class="note"><UnitText {room} text={item.compactDescription}/></p>
      {/if}

      {#if extras.length}
        <div class="extras">
          {#each extras as [label, value], i (i)}
            <span class="extra">{#if label}<b>{label}:</b>{" "}{/if}<UnitText {room} text={value}/></span>
          {/each}
        </div>
      {/if}
    </div>

    <div class="bottom">
      <div class="votes"><VoteScale {room} {item}/></div>
    </div>
  </div>
</article>

{#if lightbox !== undefined}
  <Lightbox
    {room}
    photos={photos.map(src => ({ src, alt: item.name }))}
    start={lightbox}
    cover={onCover ? { current: item.photo, set: onCover } : undefined}
    close={() => (lightbox = undefined)}
  />
{/if}

<style>
  .row-card {
    display:grid; grid-template-columns:minmax(0,1fr); min-width:0;
    border:1px solid var(--line); background:var(--surface); overflow:hidden;
    transition:background-color 170ms var(--ease-out-fast), border-color 170ms var(--ease-out-fast), box-shadow 180ms var(--ease-out-fast), opacity 160ms var(--ease-out-fast);
  }
  .row-card.has-photos { grid-template-columns:clamp(250px,36%,370px) minmax(0,1fr); }
  .row-card.picked {
    border-color:color-mix(in srgb, var(--accent) 42%, var(--line));
    background:color-mix(in srgb, var(--accent-soft) 28%, var(--surface));
    box-shadow:inset 3px 0 0 var(--accent);
  }
  .row-card.trashed { opacity:.74; }
  .row-card.trashed:hover, .row-card.trashed:has(:focus-visible) { opacity:1; }
  .row-card.done .info .top { opacity:.6; }
  @media (hover:hover) {
    .row-card:hover {
      border-color:color-mix(in srgb, var(--accent) 34%, var(--line));
      background:color-mix(in srgb, var(--soft) 52%, var(--surface));
    }
    .row-card.picked:hover {
      background:color-mix(in srgb, var(--accent-soft) 40%, var(--surface));
    }
    .row-card:hover :global(.vote-scale.unvoted .dot) {
      scale:1.12;
      box-shadow:inset 0 0 0 1.75px var(--accent), 0 0 0 2.5px var(--behind-scale);
    }
  }

  .media {
    position:relative; min-width:0; min-height:232px; background:#1a141a; overflow:hidden;
    --accent:var(--photo-accent); --accent-ink:var(--photo-accent-ink);
  }
  /* Pin the slider track to the media box so tall portrait photos never stretch the row height. */
  .track {
    position:absolute; inset:0; display:flex; width:100%; height:100%; overflow-x:auto; overflow-y:hidden;
    scroll-snap-type:x mandatory; scrollbar-width:none; overscroll-behavior-x:contain;
  }
  .track::-webkit-scrollbar { display:none; }
  .slide { position:relative; flex:0 0 100%; width:100%; height:100%; scroll-snap-align:start; scroll-snap-stop:always; }
  .photo-btn { display:block; width:100%; height:100%; padding:0; cursor:zoom-in; }
  .photo-btn img { width:100%; height:100%; object-fit:cover; display:block; }

  .badge {
    position:absolute; top:0; left:0; display:inline-flex; align-items:center; gap:5px;
    padding:4px 9px; background:rgb(12 8 12 / .72); color:#fff; font-size:12px; font-weight:650; line-height:1.35;
    pointer-events:none;
  }
  .badge.accent { background:var(--accent); color:var(--accent-ink); }

  .nav {
    position:absolute; top:50%; translate:0 -50%; z-index:2;
    display:grid; place-items:center; width:32px; height:32px; border-radius:50%;
    background:rgb(14 10 14 / .68); color:#fff; backdrop-filter:blur(6px);
    opacity:0; pointer-events:none;
    transition:opacity 160ms var(--ease-out-fast), translate 170ms var(--ease-out-fast), background-color 120ms, scale 150ms var(--ease-settle);
  }
  .nav.prev { left:8px; translate:-5px -50%; }
  .nav.next { right:8px; translate:5px -50%; }
  .nav:not(:disabled):hover { background:rgb(14 10 14 / .9); color:var(--accent); }
  .nav:not(:disabled):active { scale:.9; transition-duration:65ms; }
  .media:is(:hover, :focus-within) .nav:not(:disabled) { opacity:1; pointer-events:auto; translate:0 -50%; }
  @media (hover:none) {
    .nav:not(:disabled) { opacity:.82; pointer-events:auto; translate:0 -50%; }
  }

  .dots {
    position:absolute; left:50%; bottom:9px; translate:-50% 0; z-index:2;
    display:flex; align-items:center; gap:5px; max-width:calc(100% - 92px);
    padding:4px 7px; border-radius:999px; background:rgb(12 8 12 / .48); backdrop-filter:blur(6px);
  }
  .pip {
    width:6px; height:6px; flex:none; border-radius:999px; padding:0;
    background:rgb(255 255 255 / .46);
    transition:width 170ms var(--ease-out-fast), background-color 140ms;
  }
  .pip:hover { background:rgb(255 255 255 / .8); }
  .pip.on { width:15px; background:#fff; }

  .counter {
    position:absolute; right:8px; bottom:9px; z-index:2; pointer-events:none;
    padding:2px 7px; border-radius:999px; background:rgb(12 8 12 / .56); color:rgb(255 255 255 / .92);
    font-size:11px; font-weight:600; font-variant-numeric:tabular-nums; backdrop-filter:blur(6px);
  }

  .info {
    display:flex; flex-direction:column; justify-content:space-between; gap:12px;
    min-width:0; padding:14px 18px 12px;
  }
  .top { display:flex; flex-direction:column; gap:6px; min-width:0; }
  .head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
  .title-line { display:flex; align-items:baseline; gap:8px; min-width:0; flex:1; }
  .inline-badge {
    flex:none; padding:2px 7px; border-radius:5px; background:var(--soft); color:var(--dim);
    font-size:11.5px; font-weight:640; line-height:1.4;
  }
  .inline-badge.accent { background:var(--accent); color:var(--accent-ink); }
  .title {
    color:var(--ink); font-size:17.5px; font-weight:640; line-height:1.24; letter-spacing:-.02em;
    text-align:start; text-wrap:balance; overflow-wrap:anywhere; transition:color 120ms;
  }
  .title:hover { color:var(--accent); }

  .controls {
    display:flex; align-items:center; gap:4px; flex:none; margin-top:-4px; margin-right:-4px; color:var(--muted);
    transition:color 130ms;
  }
  .row-card:hover .controls, .row-card:focus-within .controls { color:var(--dim); }
  .check { display:grid; place-items:center; width:32px; height:32px; }
  .check span {
    display:grid; place-items:center; width:18px; height:18px; border:1.5px solid var(--edge); border-radius:4px;
    transition:background-color 130ms, border-color 130ms, scale 150ms var(--ease-settle);
  }
  .check:hover span { border-color:var(--accent); }
  .check:active span { scale:.86; }
  .check.on span { border-color:var(--accent); background:var(--accent); color:var(--accent-ink); }

  .meta {
    display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 12px;
    font-size:13.5px; color:var(--muted); font-variant-numeric:tabular-nums;
  }
  .price { color:var(--ink); font-size:15px; font-weight:660; }
  .moved { color:var(--accent); font-size:12.5px; font-weight:580; }
  .moved.up { color:var(--warn); }
  .rating { color:var(--ink); font-weight:580; }
  .rating i { color:#e8a71b; font-style:normal; }
  .rating small { color:var(--muted); font-weight:450; }
  .facts { display:inline-flex; flex-wrap:wrap; align-items:center; gap:2px 10px; color:var(--dim); font-weight:500; }
  .facts > :global(span:not(:has(svg)) + span:not(:has(svg)))::before { content:"·"; margin-inline-end:10px; color:var(--muted); }

  .plans { display:flex; flex-wrap:wrap; gap:6px; }
  .plan { font-size:12.5px; color:var(--dim); font-variant-numeric:tabular-nums; }
  .plan.confirmed { color:var(--accent); font-weight:560; }

  .note { margin:0; font-size:13.5px; line-height:1.48; color:var(--ink); text-wrap:pretty; overflow-wrap:anywhere; }
  .summary {
    margin:0; font-size:12.5px; line-height:1.45; color:var(--muted); text-wrap:pretty; overflow-wrap:anywhere;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden;
  }
  .summary.primary-desc { font-size:13.5px; color:var(--dim); -webkit-line-clamp:4; line-clamp:4; }

  .extras { display:flex; flex-wrap:wrap; gap:5px 7px; padding-top:2px; }
  .extra {
    display:inline-flex; align-items:baseline; gap:3px; padding:2px 8px; border-radius:5px;
    background:var(--soft); color:var(--dim); font-size:12px; line-height:1.4;
  }
  .extra b { color:var(--muted); font-weight:560; }

  .bottom { display:flex; align-items:center; justify-content:space-between; gap:12px; padding-top:4px; }
  .votes { flex:1; max-width:350px; container-type:inline-size; --behind:var(--surface); }
  .row-card.picked .votes { --behind:color-mix(in srgb, var(--accent-soft) 28%, var(--surface)); }
  @media (hover:hover) {
    .row-card:hover .votes { --behind:color-mix(in srgb, var(--soft) 52%, var(--surface)); }
    .row-card.picked:hover .votes { --behind:color-mix(in srgb, var(--accent-soft) 40%, var(--surface)); }
  }

  @container lists (max-width:680px) {
    .row-card.has-photos { grid-template-columns:minmax(0,1fr); }
    .media { height:220px; min-height:0; }
    .info { padding:12px 14px 10px; }
  }
</style>
