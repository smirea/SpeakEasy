<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemIcon, itemLead, itemMapUrl, itemMark, itemPhotos, type ViewRow } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import type { BlockHost } from "./host.ts";
  import Over from "./Over.svelte";

  // An item's picture with what people look for first written on it: its name, rating and price. A mouse gets its other
  // pictures and quick actions there too. Without a picture, the same words stand on a plain ground beside its type.
  let { room, row, show = "all", pin, color = "var(--accent)", quick = true }: {
    room: BlockHost;
    row: ViewRow;
    /** A small picture beside the words only carries the rating. */
    show?: "all" | "name" | "rating" | "nothing";
    /** Its number on the map, in the color of its group. */
    pin?: number;
    color?: string;
    quick?: boolean;
  } = $props();
  const item = $derived(row.item);
  const lead = $derived(item && itemLead(item, room));
  let failed = $state<Record<string, boolean>>({}), at = $state(0);
  const photos = $derived(item ? itemPhotos(item).filter(photo => !failed[photo]) : []);
  const photo = $derived(photos[Math.min(at, photos.length - 1)]);
  const mark = $derived(item && !photo ? itemMark(item) : undefined);
  const map = $derived(item && itemMapUrl(item));
  const picked = $derived(item?.state === "pick");
  const named = $derived(show === "all" || show === "name");
  const rating = $derived(show !== "nothing" ? lead?.rating : undefined);
  const price = $derived(show === "all" ? lead?.price : undefined);
  const flip = (by: number) => (at = (at + by + photos.length) % photos.length);
</script>

{#snippet draw(path: string)}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{@html path}</svg>{/snippet}

<div class="cover" class:bare={!photo} class:small={show === "rating" || show === "nothing"} class:named
  {@attach feedback(undefined, () => ({ name: row.name, photos: photos.length, picked }))}>
  {#if photo}
    <img src={room.photo(photo, !at)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[photo] = true)}/>
  {:else if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
  {:else}<span class="type"><ItemIcon type={item ? itemIcon(item).icon : "place"} size={show === "all" ? 38 : 24}/></span>{/if}
  {#if item}<button class="whole" tabindex="-1" aria-label={row.name} onclick={() => room.open(item)}></button>
  {:else if row.href}<a class="whole" tabindex="-1" aria-label={row.name} href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer"></a>{/if}
  {#if pin}<b class="pin" style:background={color} style:color={color === "var(--accent)" ? "var(--accent-ink)" : "#fff"}>{pin}</b>{:else if picked && quick}<span class="picked">✓ Picked</span>{/if}
  {#if named || rating}<Over name={named ? row.name : undefined} {rating} reviews={show === "rating" ? undefined : lead?.reviews} {price} plain={!photo} small={show === "rating"}/>{/if}
  {#if item && quick}
    <div class="quick">
      {#if photos.length > 1}
        <button aria-label="Previous photo" onclick={() => flip(-1)}>{@render draw('<path d="m15 18-6-6 6-6"/>')}</button><span>{Math.min(at, photos.length - 1) + 1}/{photos.length}</span><button aria-label="Next photo" onclick={() => flip(1)}>{@render draw('<path d="m9 18 6-6-6-6"/>')}</button>
      {/if}
      <i></i>
      {#if item.type !== "task" && !item.suggested}<button class:on={picked} aria-label={picked ? "Picked" : "Pick"} title={picked ? "Picked" : "Pick"} aria-pressed={picked} onclick={() => room.setItemState(item, picked ? "idea" : "pick")}>{@render draw('<path d="m5 12.5 4.5 4.5L19 7.5"/>')}</button>{/if}
      {#if room.plan}<button aria-label="Plan" title="Plan" onclick={() => room.plan?.(item)}>{@render draw('<path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4"/><path d="M12 13.5v5M9.5 16h5"/>')}</button>{/if}
      {#if map}<a aria-label="Open in Maps" title="Open in Maps" href={map} target="_blank" rel="noopener noreferrer">{@render draw('<path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>')}</a>{/if}
      {#if item.href}<a aria-label="Open its page" title="Open its page" href={item.href} target="_blank" rel="noopener noreferrer">{@render draw('<path d="M7 17 17 7M8 7h9v9"/>')}</a>{/if}
    </div>
  {/if}
</div>

<style>
  .cover { position:relative; isolation:isolate; width:100%; height:100%; min-height:0; overflow:hidden; background:var(--soft); color:#fff; container-type:size; }
  img { position:absolute; z-index:-1; inset:0; width:100%; height:100%; max-width:none; object-fit:cover; transition:scale 420ms var(--ease-out-fast); }
  .whole { position:absolute; inset:0; }
  .pin { position:absolute; top:0; left:0; min-width:26px; padding:3px 7px; font-size:12.5px; font-weight:700; line-height:1.45; text-align:center; font-variant-numeric:tabular-nums; pointer-events:none; }
  .picked { position:absolute; top:0; left:0; padding:3px 9px; background:var(--accent); color:var(--accent-ink); font-size:12px; font-weight:650; line-height:1.55; pointer-events:none; }
  .bare { color:var(--ink); }
  .type, .mark { position:absolute; inset:0; display:grid; place-content:center; justify-items:center; color:color-mix(in srgb,var(--muted) 72%,transparent); pointer-events:none; }
  .mark { color:var(--ink); font-size:26px; font-weight:640; line-height:1; letter-spacing:-.03em; font-variant-numeric:tabular-nums; text-align:center; }
  .mark small { margin-bottom:4px; color:var(--accent); font-size:12px; font-weight:640; letter-spacing:0; }
  .bare.named :is(.type, .mark) { inset:14px 13px auto; place-content:start; justify-items:start; }
  .bare.named .mark { font-size:32px; }
  .small .mark { font-size:21px; }
  .quick { position:absolute; inset:0 0 auto; display:none; align-items:stretch; height:34px; opacity:0; translate:0 -4px; transition:opacity 120ms, translate 150ms var(--ease-out-fast); pointer-events:none; }
  .quick > i { flex:1; }
  .quick :is(button, a, span) { display:grid; place-items:center; min-width:34px; background:rgb(12 10 12/.66); color:#fff; font-size:12px; font-weight:600; font-variant-numeric:tabular-nums; pointer-events:auto; }
  .quick span { min-width:26px; }
  .quick :is(button, a):hover { background:var(--accent); color:var(--accent-ink); }
  .quick .on { color:var(--accent); }
  .quick .on:hover { color:var(--accent-ink); }
  @media(hover:hover) {
    .quick { display:flex; }
    .cover:is(:hover, :focus-within) .quick { opacity:1; translate:0; }
    .cover:hover img { scale:1.035; }
    .cover:hover:has(.quick button:first-child + span) .picked { opacity:0; }
  }
  /* Too narrow for every action: the arrows for its pictures go first, then all but the ones to decide with. */
  @container (max-width:250px) { .quick span, .quick span + button, .quick button:has(+ span) { display:none; } }
  @container (max-width:135px) or (max-height:78px) { .quick a, .quick { display:none; } }
</style>
