<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemFacts, itemIcon, itemLead, itemMark, itemPhotos, priceChange, type ListItem } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import Lightbox from "./Lightbox.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // Full-row horizontal layout for information-dense items (such as apartments or stays):
  // photo slider on the left (or dark editorial mark tile when bare) and complete metrics,
  // notes, inline extras, actions, and vote bar on the right.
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
  // Track programmatic scroll target separately so intermediate scroll events never swallow rapid arrow clicks.
  let pending: number | undefined;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;

  const photos = $derived(itemPhotos(item).filter(src => !failed[src]));
  const mark = $derived(!photos.length ? itemMark(item) : undefined);
  const lead = $derived(itemLead(item, room, memberName(room)));
  const moved = $derived(priceChange(item, room.currency, room.rates));
  const picked = $derived(item.state === "pick");
  const backup = $derived(item.state === "backup");
  // Picked state is shown by the subtle row tint and pinned Pick checkmark; corner badges stay for Backup/New/Kept.
  const badge = $derived(backup ? "Backup" : tag);
  const plans = $derived(item.plans ?? []);
  // Show every detail from itemFacts (beds, check-in/out, hours, extras) without duplicating what lead.facts already shows with icons.
  const leadLabels = $derived(new Set(
    item.type === "stay" ? ["Bedrooms", "Baths"]
      : item.type === "activity" || item.type === "travel" ? ["Duration"]
        : item.type === "food" || item.type === "place" ? [""]
          : item.type === "event" ? ["Date", "Starts", "Venue"]
            : item.type === "task" ? ["Owner", "Due"]
              : [],
  ));
  const detailFacts = $derived(itemFacts(item, memberName(room)).filter(([label]) => !leadLabels.has(label)));

  $effect(() => {
    if (at >= photos.length) {
      at = Math.max(0, photos.length - 1);
      pending = undefined;
    }
    return () => clearTimeout(scrollTimer);
  });

  function go(to: number, relative = false) {
    if (!track || !photos.length) return;
    const base = pending ?? at;
    const target = Math.max(0, Math.min(photos.length - 1, relative ? base + to : to));
    if (target === at && pending === undefined) return;
    pending = target;
    at = target;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      pending = undefined;
    }, 650);
    track.scrollTo({ left: target * track.clientWidth, behavior: "smooth" });
  }

  function releaseScroll() {
    pending = undefined;
    clearTimeout(scrollTimer);
  }

  function onScroll() {
    if (!track || !track.clientWidth) return;
    const next = Math.round(track.scrollLeft / track.clientWidth);
    if (pending !== undefined) {
      if (next === pending) releaseScroll();
      return;
    }
    if (next !== at && next >= 0 && next < photos.length) at = next;
  }
</script>

<article class="row-card" class:picked class:done={done?.on} class:trashed={!!dumpster}
  {@attach feedback("ItemRowCard", () => ({ name: item.name, state: item.state, photos: photos.length, photoIndex: at, votes: item.votes }))}>
  <div class="media" class:bare={!photos.length} {@attach feedback("PhotoSlider", () => ({ count: photos.length, at }))}>
    {#if photos.length}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="track" bind:this={track} onscroll={onScroll} onscrollend={releaseScroll} onpointerdown={releaseScroll} onwheel={releaseScroll}>
        {#each photos as src, i (src)}
          <div class="slide">
            <button class="photo-btn" type="button" aria-label={`Open ${item.name} photo ${i + 1} of ${photos.length}`} onclick={() => (lightbox = i)}>
              <img src={room.photo(src, i === 0)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[src] = true)}/>
            </button>
          </div>
        {/each}
      </div>

      {#if photos.length > 1}
        <button type="button" class="nav prev" aria-label="Previous photo" disabled={at === 0} onclick={() => go(-1, true)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button type="button" class="nav next" aria-label="Next photo" disabled={at === photos.length - 1} onclick={() => go(1, true)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>
        <div class="segments" role="group" aria-label="Photos">
          {#each photos as src, i (src)}
            <button type="button" class="seg" class:on={i === at} aria-current={i === at ? "true" : undefined} aria-label={`Photo ${i + 1} of ${photos.length}`} onclick={() => go(i)}>
              <span aria-hidden="true"></span>
            </button>
          {/each}
        </div>
      {/if}
    {:else}
      <button type="button" class="bare-btn" aria-label={item.name} onclick={() => room.open(item)}>
        {#if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
        {:else}<span class="ghost"><ItemIcon type={itemIcon(item).icon} size={96}/></span>{/if}
      </button>
    {/if}

    {#if badge}
      <span class="badge">{badge}</span>
    {/if}
  </div>

  <div class="info">
    <button type="button" class="whole" aria-label={item.name} onclick={() => room.open(item)}></button>
    <div class="top">
      <div class="head">
        <h3 class="title">{item.name}</h3>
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

      {#if detailFacts.length}
        <p class="extras">
          {#each detailFacts as [label, value], i (i)}
            <span class="extra">{#if label}<span class="extra-label">{label}</span>{" "}{/if}<UnitText {room} text={value}/></span>
          {/each}
        </p>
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
    display:grid; grid-template-columns:clamp(210px,29%,300px) minmax(0,1fr); min-width:0;
    background:transparent;
    transition:background-color 160ms var(--ease-out-fast);
  }
  .row-card.picked { background:color-mix(in srgb, var(--accent-soft) 34%, transparent); }
  .row-card.done .info .top > :not(.head), .row-card.done .title { opacity:.58; }
  .row-card.trashed .media img { filter:saturate(.25) brightness(.65); transition:filter 180ms var(--ease-out-fast); }
  .row-card.trashed .info .top > :not(.head), .row-card.trashed .title { opacity:.66; transition:opacity 180ms var(--ease-out-fast); }
  .row-card.trashed:hover .media img, .row-card.trashed:has(:global(:focus-visible)) .media img { filter:saturate(.65) brightness(.85); }
  .row-card.trashed:hover .info .top > :not(.head), .row-card.trashed:hover .title { opacity:1; }
  @media (hover:hover) {
    .row-card:hover {
      --vote-nudge:1.12; --vote-ring:100%;
      background:color-mix(in srgb, var(--soft) 52%, transparent);
    }
    .row-card.picked:hover { background:color-mix(in srgb, var(--accent-soft) 46%, transparent); }
  }

  .media {
    position:relative; min-width:0; min-height:176px; background:#1a141a; overflow:hidden;
    --accent:var(--photo-accent); --accent-ink:var(--photo-accent-ink);
  }
  .media.bare { background:color-mix(in srgb, var(--photo-accent) 7%, #221a23); color:#fff; }
  .bare-btn { position:relative; display:grid; place-items:center; width:100%; height:100%; padding:14px; color:inherit; }
  .mark { font-size:28px; font-weight:640; line-height:1; letter-spacing:-.035em; text-align:center; font-variant-numeric:tabular-nums; }
  .mark small { display:block; margin-bottom:4px; color:var(--accent); font-size:12.5px; letter-spacing:0; }
  .ghost { opacity:.14; line-height:0; }
  .ghost :global(svg) { stroke-width:1.1; }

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
    position:absolute; top:0; left:0; display:inline-flex; align-items:center;
    height:25px; padding:0 8px; background:rgb(12 8 12 / .66); color:#fff; font-size:12px; font-weight:620; line-height:1;
    pointer-events:none;
  }

  .nav {
    position:absolute; top:50%; translate:0 -50%; z-index:2;
    display:grid; place-items:center; width:28px; height:40px; border-radius:0;
    background:rgb(12 8 12 / .64); color:#fff;
    opacity:0; pointer-events:none;
    transition:opacity 150ms var(--ease-out-fast), background-color 120ms, color 120ms, scale 150ms var(--ease-settle);
  }
  .nav.prev { left:0; }
  .nav.next { right:0; }
  .nav:not(:disabled):hover { background:rgb(12 8 12 / .88); color:var(--accent); }
  .nav:not(:disabled):active { scale:.92; transition-duration:65ms; }
  .media:is(:hover, :focus-within) .nav:not(:disabled) { opacity:1; pointer-events:auto; }
  /* Keep disabled end arrows catching rapid clicks so an extra click never falls through to the lightbox. */
  .media:is(:hover, :focus-within) .nav:disabled { opacity:0; pointer-events:auto; cursor:default; }
  @media (hover:none) {
    .nav:not(:disabled) { opacity:.82; pointer-events:auto; }
  }

  .segments {
    position:absolute; inset:auto 0 0; z-index:2;
    display:flex; align-items:flex-end; gap:2px; padding:0 5px;
    background:linear-gradient(to top, rgb(8 4 8 / .58), transparent);
  }
  .seg {
    flex:1 1 0; min-width:0; padding:12px 0 5px; display:flex; align-items:flex-end; cursor:pointer;
  }
  .seg span {
    display:block; width:100%; height:2px; background:rgb(255 255 255 / .38);
    transition:background-color 140ms, height 140ms var(--ease-out-fast);
  }
  .seg:hover span { background:rgb(255 255 255 / .78); height:3px; }
  .seg.on span { background:#fff; height:3px; }

  .info {
    position:relative; display:flex; flex-direction:column; justify-content:flex-start; gap:8px;
    min-width:0; padding:10px 14px 10px 16px;
  }
  .whole { position:absolute; inset:0; z-index:0; outline-offset:-2px; }
  .top { position:relative; z-index:1; display:flex; flex-direction:column; gap:5px; min-width:0; pointer-events:none; }
  .head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
  .title {
    margin:0; flex:1; min-width:0; color:var(--ink); font-size:17px; font-weight:640; line-height:1.22; letter-spacing:-.02em;
    text-wrap:balance; overflow-wrap:anywhere; transition:color 120ms;
  }
  @media (hover:hover) {
    .info:has(.whole:hover) .title { color:var(--accent); }
  }

  .controls {
    display:flex; align-items:center; gap:4px; flex:none; margin-top:-4px; margin-right:-4px; color:var(--muted);
    pointer-events:auto; transition:color 130ms;
  }
  .row-card:hover .controls, .row-card:focus-within .controls { color:var(--dim); }
  .check { display:grid; place-items:center; width:32px; height:32px; }
  .check span {
    display:grid; place-items:center; width:18px; height:18px; border:1.5px solid var(--edge);
    transition:background-color 130ms, border-color 130ms, scale 150ms var(--ease-settle);
  }
  .check:hover span { border-color:var(--accent); }
  .check:active span { scale:.86; }
  .check.on span { border-color:var(--accent); background:var(--accent); color:var(--accent-ink); }

  .meta {
    display:flex; flex-wrap:wrap; align-items:baseline; gap:3px 11px;
    font-size:13.5px; color:var(--muted); font-variant-numeric:tabular-nums;
  }
  .price { color:var(--ink); font-size:14.5px; font-weight:660; }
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

  .note {
    margin:0; font-size:13.5px; line-height:1.45; color:var(--ink); text-wrap:pretty; overflow-wrap:anywhere;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; line-clamp:4; overflow:hidden;
  }
  .summary {
    margin:0; font-size:12.5px; line-height:1.44; color:var(--muted); text-wrap:pretty; overflow-wrap:anywhere;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; overflow:hidden;
  }
  .summary.primary-desc { font-size:13.5px; color:var(--dim); -webkit-line-clamp:3; line-clamp:3; }

  .extras { margin:0; font-size:12.5px; line-height:1.42; color:var(--dim); }
  .extra + .extra::before { content:"·"; margin-inline:7px; color:var(--muted); }
  .extra-label { color:var(--muted); font-weight:520; }

  .bottom { position:relative; z-index:1; display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:auto; padding-top:2px; pointer-events:none; }
  .votes { flex:1; max-width:350px; container-type:inline-size; pointer-events:auto; --behind:var(--surface); }
  .row-card.picked .votes { --behind:color-mix(in srgb, var(--accent-soft) 34%, var(--surface)); }
  @media (hover:hover) {
    .row-card:hover .votes { --behind:color-mix(in srgb, var(--soft) 52%, var(--surface)); }
    .row-card.picked:hover .votes { --behind:color-mix(in srgb, var(--accent-soft) 46%, var(--surface)); }
  }

  @container lists (max-width:640px) {
    .row-card { grid-template-columns:minmax(0,1fr); }
    .media { height:168px; min-height:0; }
    .info { padding:10px 12px 10px; }
  }
</style>
