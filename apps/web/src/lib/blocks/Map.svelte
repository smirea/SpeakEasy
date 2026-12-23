<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatMeters, legText, metersBetween, type PartOf, type Point, type ViewGroup, type ViewRow } from "@repo/shared";
  import { seriesColor, type BlockHost } from "./host.ts";
  import GroupTabs from "./GroupTabs.svelte";
  import ItemPhoto from "./ItemPhoto.svelte";
  import ItemText from "./ItemText.svelte";
  import { useLegs } from "./legs.svelte.ts";
  import MapCanvas, { type Pin } from "./MapCanvas.svelte";
  import Rows from "./Rows.svelte";
  import Track from "./Track.svelte";

  let { room, part, groups, article = false }: { room: BlockHost; part: PartOf<"items">; groups: ViewGroup[]; article?: boolean } = $props();
  let width = $state(0), failed = $state(false), large = $state(false), chosen = $state(-1), active = $state(""), me = $state.raw<Point>(), locating = $state(false);
  let whole = $state<HTMLDivElement>();
  const several = $derived(groups.length > 1);
  const color = (index: number) => (several ? seriesColor(index) : "var(--accent)");
  const shown = $derived(groups.map((group, index) => ({ group, index })).filter(({ index }) => chosen < 0 || chosen === index));
  const rows = $derived(shown.flatMap(({ group, index }) => group.rows.map(row => ({ row, index }))));
  const pins = $derived.by(() => {
    const seen = new Map<string, Pin>();
    for (const { row, index } of rows) if (row.pin && row.item && !seen.has(row.item.id))
      seen.set(row.item.id, { id: row.item.id, lat: row.item.lat!, lng: row.item.lng!, label: String(row.pin), name: row.name, color: color(index) });
    return [...seen.values()];
  });
  // A vote replaces every item. The map only hears about places that moved.
  let kept: Pin[] = [];
  const steady = $derived((kept = JSON.stringify(kept) === JSON.stringify(pins) ? kept : pins));
  const legs = useLegs(() => room, () => groups, () => !!part.route);
  const paths = $derived(part.route ? shown.flatMap(({ group, index }) => legs.path(group, color(index))) : []);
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

<svelte:window onkeydown={event => { if (large && event.key === "Escape") { event.preventDefault(); enlarge(); } }}/>

{#if failed || (width > 0 && !groups.some(group => group.rows.some(row => row.pin)))}
  <Rows {room} {groups} {article}/>
{:else}
  <div class="map" class:wide class:large class:article bind:this={whole} bind:clientWidth={width}
    {@attach feedback(undefined, () => ({ places: rows.map(({ row }) => row.name), active, wide, large }))}>
    {#if several}<div class="tabs"><GroupTabs all titles={groups.map((group, i) => group.title ?? `Part ${i + 1}`)} colors={groups.map((_, i) => color(i))} bind:chosen/></div>{/if}
    <div class="view">
      {#key large}<MapCanvas pins={steady} {paths} {me} {active} {pick} roam={large} fail={() => { if (large) enlarge(); failed = true; }}/>{/key}
      <div class="tools">
        {#if "geolocation" in navigator && !room.framed}<button class:on={!!me} class:busy={locating} aria-label="Show where I am" title="Show where I am" onclick={locate}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-8-8 18-2-8Z"/></svg></button>{/if}
        {#if !room.framed}<button aria-label={large ? "Close the map" : "Larger map"} title={large ? "Close" : "Larger map"} onclick={enlarge}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={large ? "M18 6 6 18M6 6l12 12" : "M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"}/></svg></button>{/if}
      </div>
    </div>
    {#if wide}
      <div class="side">
        {#each shown as { group, index } (index)}
          {#if several && group.title}<h4><i style:background={color(index)}></i>{group.title}</h4>{/if}
          {#each group.rows as row (row.id)}
            {@const leg = legs.after(row)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <article data-item={row.item?.id} class:active={!!active && row.item?.id === active} onpointerenter={event => { if (event.pointerType === "mouse" && row.item) active = row.item.id; }}
              {@attach feedback("MapRow", () => ({ name: row.name, pin: row.pin }))}>
              <button class="cover" tabindex="-1" aria-label={row.name} disabled={!row.item} onclick={() => row.item && room.open(row.item)}><ItemPhoto {room} item={row.item}/>{#if row.pin}<b style:background={color(index)}>{row.pin}</b>{/if}</button>
              <div class="words"><ItemText {room} {row} away={away(row)}/></div>
            </article>
            {#if leg}<p class="leg" title={formatMeters(leg.meters, room.distance)}>{legText(leg)}</p>{/if}
          {/each}
        {/each}
      </div>
    {:else}
      <div class="cards">
        <Track one label="Places on the map" bind:at={() => at, index => (active = rows[index]?.row.item?.id ?? "")}>
          {#each rows as { row, index } (row.id)}
            <article data-item={row.item?.id} {@attach feedback("MapCard", () => ({ name: row.name, pin: row.pin }))}>
              <button class="cover" tabindex="-1" aria-label={row.name} disabled={!row.item} onclick={() => row.item && room.open(row.item)}><ItemPhoto {room} item={row.item}/>{#if row.pin}<b style:background={color(index)}>{row.pin}</b>{/if}</button>
              <div class="words"><ItemText {room} {row} clamp away={away(row)}/></div>
            </article>
          {/each}
        </Track>
      </div>
    {/if}
  </div>
{/if}

<style>
  .map { width:100%; max-width:none; border-block:1px solid var(--line); color:var(--ink); background:var(--surface); }
  .tabs { border-bottom:1px solid var(--line); }
  .view { position:relative; height:clamp(240px,62cqi,320px); }
  .tools { position:absolute; top:0; right:0; display:flex; background:var(--surface); }
  .tools button { display:grid; place-items:center; width:38px; height:38px; color:var(--dim); }
  .tools button + button { border-left:1px solid var(--line); }
  .tools :is(button:hover, .on) { color:var(--accent); }
  .busy { animation:busy 900ms ease-in-out infinite alternate; }
  @keyframes busy { to { opacity:.35; } }
  .cards { --track-start:0px; border-top:1px solid var(--line); }
  article { position:relative; display:grid; grid-template-columns:104px minmax(0,1fr); gap:13px; min-height:112px; }
  .cards article { width:min(326px,86cqi); }
  .cards article:not(:last-child) { box-shadow:1px 0 0 var(--line); }
  .words { min-width:0; padding:10px 14px 9px 0; }
  .cover { position:relative; display:block; min-height:100%; overflow:hidden; contain:size; }
  .cover:disabled { opacity:1; }
  .cover b { position:absolute; top:0; left:0; min-width:24px; padding:2px 6px; color:var(--surface); font-size:12px; font-weight:700; text-align:center; font-variant-numeric:tabular-nums; }
  h4 { display:flex; align-items:center; gap:8px; margin:0; padding:12px 14px 9px var(--gutter-start,14px); border-bottom:1px solid var(--line); font-size:13px; font-weight:620; }
  h4 i { width:9px; height:9px; border-radius:50%; }
  /* The list gives up the text column, or a wide page would leave its cards no room. */
  .wide { --gutter-start:20px; display:grid; grid-template-columns:clamp(330px,36%,440px) minmax(0,1fr); }
  .wide .tabs { grid-column:1 / -1; }
  .wide .view { grid-column:2; grid-row:var(--row,1); height:clamp(380px,46cqi,560px); }
  .wide:has(.tabs) { --row:2; }
  .side { grid-column:1; grid-row:var(--row,1); overflow-y:auto; max-height:clamp(380px,46cqi,560px); overscroll-behavior:auto; }
  .side article { padding-inline-start:var(--gutter-start,0px); border-bottom:1px solid var(--line); transition:background-color 120ms; }
  .side article.active { background:var(--soft); --behind:var(--soft); }
  .leg { margin:0; padding:5px 14px 5px calc(var(--gutter-start,0px) + 117px); border-bottom:1px solid var(--line); color:var(--muted); font-size:12px; }
  .large { position:fixed; inset:0; display:flex; flex-direction:column; width:100vw; height:100dvh; max-height:none; margin:0; padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom); border:0; overflow:hidden; --gutter-start:16px; --gutter-end:16px; animation:reveal 150ms var(--ease-out-fast); }
  .large .view { flex:1; height:auto; min-height:0; }
  .large.wide { display:grid; grid-template:auto minmax(0,1fr) / minmax(330px,420px) minmax(0,1fr); }
  .large.wide:not(:has(.tabs)) { grid-template-rows:minmax(0,1fr); }
  .large.wide :is(.view, .side) { height:100%; max-height:none; }
</style>
