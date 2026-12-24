<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatMeters, metersBetween, type PartOf, type Point, type ViewGroup, type ViewRow } from "@repo/shared";
  import { seriesColor, type BlockHost } from "./host.ts";
  import { touchTip } from "../touchTip.ts";
  import GroupTabs from "./GroupTabs.svelte";
  import Card from "./Card.svelte";
  import MapCanvas from "./MapCanvas.svelte";
  import { pinsOf, type Pin } from "./pins.ts";
  import Rows from "./Rows.svelte";
  import Track from "./Track.svelte";

  let { room, part, groups, article = false }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[]; article?: boolean } = $props();
  let width = $state(0), failed = $state(false), large = $state(false), chosen = $state(-1), active = $state(""), me = $state.raw<Point>(), locating = $state(false);
  let whole = $state<HTMLDivElement>();
  const several = $derived(groups.length > 1);
  const color = (index: number) => (several ? seriesColor(index) : "var(--accent)");
  const shown = $derived(groups.map((group, index) => ({ group, index })).filter(({ index }) => chosen < 0 || chosen === index));
  const rows = $derived(shown.flatMap(({ group, index }) => group.rows.map(row => ({ row, index }))));
  const pins = $derived(pinsOf(rows.map(({ row, index }) => ({ row, color: color(index) }))));
  // A vote replaces every item. The map only hears about places that moved.
  let kept: Pin[] = [];
  const steady = $derived((kept = JSON.stringify(kept) === JSON.stringify(pins) ? kept : pins));
  const wide = $derived(width >= 760);
  const at = $derived(Math.max(0, rows.findIndex(({ row }) => row.item?.id === active)));

  const away = (row: ViewRow) => (me && row.item?.lat !== undefined && row.item.lng !== undefined ? formatMeters(metersBetween(me, { lat: row.item.lat, lng: row.item.lng }), room.distance) : undefined);
  function pick(id: string) {
    active = id;
    whole?.querySelector(`.side [data-item="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function locate() {
    locating = true;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { me = { lat: coords.latitude, lng: coords.longitude }; locating = false; },
      () => (locating = false), { maximumAge: 60_000, timeout: 10_000 });
  }
  function enlarge() {
    if (!whole) return;
    large = !large;
    // The top layer covers the app without making the map again.
    whole.popover = large ? "manual" : null;
    if (large) whole.showPopover();
  }
</script>

<!-- Escape belongs to a place opened from the map first. -->
<svelte:window onkeydown={event => { if (large && event.key === "Escape" && !document.querySelector("dialog[open]")) { event.preventDefault(); enlarge(); } }}/>

{#if failed || (width > 0 && !groups.some(group => group.rows.some(row => row.pin)))}
  <Rows {room} {groups} {article}/>
{:else}
  <div class="map" class:wide class:large class:article class:solo={rows.length === 1} class:few={rows.length <= 2} bind:this={whole} bind:clientWidth={width}
    {@attach feedback(undefined, () => ({ places: rows.map(({ row }) => row.name), active, wide, large }))}>
    {#if several}<div class="tabs"><GroupTabs all titles={groups.map((group, i) => group.title ?? `Part ${i + 1}`)} colors={groups.map((_, i) => color(i))} bind:chosen/></div>{/if}
    <div class="view">
      {#key large}<MapCanvas pins={steady} {me} {active} {pick} roam={large} fail={() => { if (large) enlarge(); failed = true; }}/>{/key}
      <div class="tools">
        {#if "geolocation" in navigator && !room.framed}<button class:on={!!me} class:busy={locating} aria-label="Show where I am" {@attach touchTip} onclick={locate}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-8-8 18-2-8Z"/></svg></button>{/if}
        {#if !room.framed}<button aria-label={large ? "Close the map" : "Larger map"} {@attach touchTip} onclick={enlarge}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={large ? "M18 6 6 18M6 6l12 12" : "M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"}/></svg></button>{/if}
      </div>
    </div>
    {#if wide}
      <div class="side">
        {#each shown as { group, index } (index)}
          {#if several && chosen < 0 && group.title}<h4><i style:background={color(index)}></i>{group.title}</h4>{/if}
          {#each group.rows as row, r (row.id)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="slot" class:alone={r % 2 === 0 && r === group.rows.length - 1} data-item={row.item?.id} class:active={!!active && row.item?.id === active} onpointerenter={event => { if (event.pointerType === "mouse" && row.item) active = row.item.id; }}
              ><Card {room} {row} pin={row.pin} color={color(index)} away={away(row)}/></div>
          {/each}
        {/each}
      </div>
    {:else}
      <div class="cards">
        <Track one label="Places on the map" bind:at={() => at, index => (active = rows[index]?.row.item?.id ?? "")}>
          {#each rows as { row, index } (row.id)}
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
            <div class="slot" data-item={row.item?.id} class:active={!!active && row.item?.id === active} onclick={() => { if (row.item) active = row.item.id; }}
              ><Card {room} {row} pin={row.pin} color={color(index)} away={away(row)}/></div>
          {/each}
        </Track>
      </div>
    {/if}
  </div>
{/if}

<style>
  .map { width:100%; max-width:none; color:var(--ink); background:var(--surface); }
  .view { position:relative; height:clamp(260px,72cqi,360px); margin-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  .tools { position:absolute; top:0; right:0; display:flex; background:var(--surface); }
  .tools button { display:grid; place-items:center; width:38px; height:38px; color:var(--dim); }
  .tools button + button { border-left:1px solid var(--line); }
  .tools :is(button:hover, .on) { color:var(--accent); }
  .busy { animation:busy 900ms ease-in-out infinite alternate; }
  @keyframes busy { to { opacity:.35; } }
  .cards { margin-top:2px; }
  .slot { position:relative; min-width:0; }
  .active::after { content:""; position:absolute; inset:0; border:2px solid var(--accent); pointer-events:none; }
  .cards .slot { flex:1 0 clamp(158px,43.5cqi,236px); max-width:292px; height:236px; }
  .cards .slot:only-child { max-width:none; flex-basis:calc(100cqi - var(--gutter-start,0px) - var(--gutter-end,0px)); }
  h4 { display:flex; align-items:center; gap:8px; margin:0; padding:12px 14px 9px var(--gutter-start,0px); font-size:13px; font-weight:620; }
  h4 i { width:9px; height:9px; border-radius:50%; }
  .wide:not(.large) > * { --gutter-start:0px; --gutter-end:0px; }
  .wide { --high:clamp(400px,34cqi,520px); display:grid; grid-template-columns:clamp(350px,36%,520px) minmax(0,1fr); }
  /* Padding, because its own width decides whether it is wide. */
  .wide:not(.large) { padding-inline:var(--gutter-start,0px) var(--gutter-end,0px); }
  .solo { --high:clamp(340px,28cqi,420px); }
  .wide .tabs { grid-column:1 / -1; }
  .wide .view { grid-column:2; grid-row:var(--row,1); height:var(--high); margin-inline:0; }
  .wide:has(.tabs) { --row:2; }
  .side { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-content:start; gap:2px; grid-column:1; grid-row:var(--row,1); overflow-y:auto; max-height:var(--high); overscroll-behavior:auto; }
  .side h4 { grid-column:1 / -1; }
  .side .slot { height:250px; }
  /* The last of an odd number takes both places, and one place alone the whole panel. */
  .side .slot.alone { grid-column:1 / -1; }
  /* So few that they stand as tall as the map. */
  .few:not(:has(h4)) .side { align-content:stretch; }
  .few:not(:has(h4)) .side .slot { height:100%; }
  .large { position:fixed; inset:0; display:flex; flex-direction:column; width:100vw; height:100dvh; max-height:none; margin:0; padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom); border:0; overflow:hidden; animation:reveal 150ms var(--ease-out-fast); }
  .large > * { --gutter-start:16px; --gutter-end:16px; }
  .large .view { margin-inline:0; }
  .large .view { flex:1; height:auto; min-height:0; }
  .large.wide { display:grid; grid-template:auto minmax(0,1fr) / minmax(350px,480px) minmax(0,1fr); }
  .large.wide:not(:has(.tabs)) { grid-template-rows:minmax(0,1fr); }
  .large.wide :is(.view, .side) { height:100%; max-height:none; }
</style>
