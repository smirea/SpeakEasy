<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { itemIcon, itemLead, itemMark, itemPhotos, voteMean, type ViewRow } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import Wanted from "./Wanted.svelte";
  import Actions from "./Actions.svelte";
  import type { BlockHost } from "./host.ts";
  import Over from "./Over.svelte";

  // An item's picture with what people look for first written on it: its name, rating and price. A mouse gets
  // quick actions there too. Without a picture, the same words stand on a plain ground beside its type.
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
  let failed = $state<Record<string, boolean>>({});
  const photo = $derived(item ? itemPhotos(item).find(photo => !failed[photo]) : undefined);
  const mark = $derived(item && !photo ? itemMark(item) : undefined);
  const picked = $derived(item?.state === "pick");
  const named = $derived(show === "all" || show === "name");
  const rating = $derived(show !== "nothing" ? lead?.rating : undefined);
  const price = $derived(show === "all" ? lead?.price : undefined);
</script>

<div class="cover" class:bare={!photo} class:small={show === "rating" || show === "nothing"} class:named
  {@attach feedback(undefined, () => ({ name: row.name, picked }))}>
  {#if photo}
    <img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[photo] = true)}/>
  {:else if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
  {:else}<span class="type"><ItemIcon type={item ? itemIcon(item).icon : "place"} size={show === "all" ? 38 : 24}/></span>{/if}
  {#if item}<button class="whole" tabindex="-1" aria-label={row.name} onclick={() => room.open(item)}></button>
  {:else if row.href}<a class="whole" tabindex="-1" aria-label={row.name} href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer"></a>{/if}
  {#if pin}<b class="pin" style:background={color} style:color={color === "var(--accent)" ? "var(--accent-ink)" : "#fff"}>{pin}</b>{:else if picked && quick}<span class="picked">✓ Picked</span>{/if}
  {#if named || rating}<Over name={named ? row.name : undefined} {rating} reviews={show === "rating" ? undefined : lead?.reviews} {price} plain={!photo} small={show === "rating"}/>{/if}
  {#if item && quick}<Wanted mean={voteMean(item.votes)}/>{/if}
  {#if item && quick && item.type !== "task"}<div class="quick"><Actions {room} {item}/></div>{/if}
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
  .quick { position:absolute; inset:0 auto auto 0; display:none; background:rgb(12 10 12/.7); opacity:0; translate:0 -4px; transition:opacity 120ms, translate 150ms var(--ease-out-fast); --accent:var(--photo-accent); --accent-ink:var(--photo-accent-ink); }
  @media(hover:hover) {
    .quick { display:block; }
    .cover:is(:hover, :focus-within) .quick { opacity:1; translate:0; }
    .cover:hover img { scale:1.035; }
    .cover:hover:has(.quick) .picked { opacity:0; }
  }
  @container (max-width:135px) or (max-height:78px) { .quick { display:none; } }
</style>
