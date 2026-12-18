<script module lang="ts">
  import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
  if (__GOOGLE_MAPS_KEY__) setOptions({ key: __GOOGLE_MAPS_KEY__, v: "weekly" });
  const colors = ["#167363", "#b54422", "#5752bb", "#ad3679", "#2766aa", "#916500"];
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { ArrowUpRight, MapPinned } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { MapPin } from "@repo/shared";
  import { shortlistLinks } from "@repo/shared";

  let { pins }: { pins: MapPin[] } = $props();
  let canvas: HTMLDivElement;
  let list: HTMLDivElement;
  let map = $state.raw<google.maps.Map>();
  let category = $state("");
  let day = $state("");
  let selected = $state<number>();
  let status = $state("Locating places…");
  const categories = $derived([...new Set(pins.map(pin => pin.category).filter(Boolean))]);
  const days = $derived([...new Set(pins.map(pin => pin.day).filter(Boolean))]);
  const places = $derived(pins.map((pin, index) => ({
    ...pin, index, color: colors[(pin.category ? categories.indexOf(pin.category) : 0) % colors.length],
  })));
  const visible = $derived(places.filter(p => (!category || p.category === category) && (!day || p.day === day)));
  const links = $derived(shortlistLinks(visible));
  const locations = new Map<string, google.maps.LatLng>();

  function focus(index: number) {
    selected = index;
    const location = locations.get(pins[index].placeId);
    if (location) map?.panTo(location);
    list.querySelector(`[data-row="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }

  onMount(() => {
    if (!__GOOGLE_MAPS_KEY__) {
      status = "Set GOOGLE_MAPS_BROWSER_KEY to display pins.";
      return;
    }
    let closed = false;
    let click: google.maps.MapsEventListener | undefined;
    async function start() {
      const [{ Map: GoogleMap }, { Place }] = await Promise.all([importLibrary("maps"), importLibrary("places")]);
      if (closed) return;
      const view = new GoogleMap(canvas, {
        center: { lat: 0, lng: 0 }, zoom: 2, mapTypeControl: false, streetViewControl: false,
      });
      click = view.data.addListener("click", (e: google.maps.Data.MouseEvent) => focus(Number(e.feature.getId())));
      // Resolve each ID once, with bounded concurrency even on long itineraries.
      const ids = new Set(pins.map(p => p.placeId));
      const queue = ids.values();
      async function locate() {
        for (const id of queue) {
          if (closed) return;
          try {
            const place = new Place({ id });
            await place.fetchFields({ fields: ["location"] });
            if (place.location) locations.set(id, place.location);
          } catch {
            // A retired ID should leave the other pins usable.
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, ids.size) }, locate));
      if (closed) return;
      map = view;
      status = locations.size ? "" : "No pins available. Try the Google Maps links below.";
    }
    start().catch(() => { status = "Map unavailable. Try the Google Maps links below."; });
    return () => { closed = true; click?.remove(); };
  });

  $effect(() => {
    const view = map;
    if (!view) return;
    selected = undefined;
    const bounds = new google.maps.LatLngBounds();
    const features: google.maps.Data.Feature[] = [];
    for (const pin of visible) {
      const position = locations.get(pin.placeId);
      if (!position) continue;
      bounds.extend(position);
      features.push(view.data.add({ id: pin.index, geometry: position }));
    }
    if (!bounds.isEmpty()) {
      if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
        view.setCenter(bounds.getCenter());
        view.setZoom(15);
      } else view.fitBounds(bounds, 36);
    }
    return () => { for (const feature of features) view.data.remove(feature); };
  });

  $effect(() => {
    const active = selected;
    const rows = places;
    map?.data.setStyle(feature => {
      const pin = rows[Number(feature.getId())];
      const current = pin.index === active;
      return {
        title: pin.name, zIndex: current ? 2 : 1,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: current ? 12 : 8,
          fillColor: pin.color, fillOpacity: 1, strokeColor: "white", strokeWeight: current ? 3 : 2 },
      };
    });
  });
</script>

<div class="places" {@attach feedback("PlaceMap", () => ({ count: visible.length, category, day, selected }))}>
  <div class="filters">
    <strong>{visible.length} {visible.length === 1 ? "place" : "places"}</strong>
    {#if categories.length}
      <select aria-label="Category" bind:value={category}>
        <option value="">All categories</option>
        {#each categories as item}<option value={item}>{item}</option>{/each}
      </select>
    {/if}
    {#if days.length}
      <select aria-label="Day" bind:value={day}>
        <option value="">All days</option>
        {#each days as item}<option value={item}>{item}</option>{/each}
      </select>
    {/if}
  </div>
  <div class="plot" {@attach feedback("GoogleMap", () => ({ selected }))}>
    <div class="canvas" bind:this={canvas}></div>
    {#if status}<span role="status">{status}</span>{/if}
  </div>
  <div class="results" bind:this={list}>
    {#if !visible.length}<p>No places match both filters.</p>{/if}
    {#each visible as pin (pin.index)}
      <div class="row" data-row={pin.index} class:active={selected===pin.index} {@attach feedback("PlaceRow", () => pin)}>
        <button aria-pressed={selected===pin.index} onclick={()=>focus(pin.index)}>
          <i style:background={pin.color}></i>
          <span>
            <strong>{pin.name}</strong>
            <small>{[pin.category,pin.day,map && !locations.has(pin.placeId) && "Pin unavailable"].filter(Boolean).join(" · ")}</small>
            {#if pin.note}<span class="note">{pin.note}</span>{/if}
          </span>
        </button>
        <a class="icon" target="_blank" rel="noopener noreferrer" aria-label={"Open "+pin.name+" in Google Maps"}
          href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(pin.name)+"&query_place_id="+pin.placeId}>
          <ArrowUpRight size={18}/>
        </a>
      </div>
    {/each}
  </div>
  {#if links.length}
    <div class="links">
      {#each links as link}
        <a class="btn" href={link.url} target="_blank" rel="noopener noreferrer"><MapPinned size={16}/>
          {links.length===1 ? "Open in Google Maps" : "Google Maps · "+link.first+"–"+link.last}
        </a>
      {/each}
    </div>
  {/if}
</div>

<style>
  .places {display:flex;flex-direction:column;height:100%;min-height:370px}
  .filters,.links {display:flex;align-items:center;gap:8px;padding:10px 14px;overflow:auto;flex:none;white-space:nowrap}
  .filters strong {margin-right:auto;font-size:13px}
  select {max-width:42%;padding:5px 7px;border:1px solid var(--edge);border-radius:8px;background:var(--surface);font-size:13px}
  .plot {position:relative;height:44%;min-height:140px;background:var(--soft)}
  .canvas {height:100%;width:100%}
  [role=status] {position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:1em;background:var(--soft);color:var(--muted)}
  .results {flex:1;overflow:auto;min-height:90px;overscroll-behavior:contain}
  .results p {padding:16px;color:var(--muted)}
  .row {display:flex;align-items:center;padding:0 12px 0 18px;border-bottom:1px solid var(--line);transition:background 130ms}
  .row:hover {background:var(--soft)}
  .row.active {background:var(--accent-soft)}
  .row button {display:flex;flex:1;align-items:baseline;gap:10px;padding:12px 8px 12px 0;overflow-wrap:anywhere;min-width:0}
  i {flex:none;width:10px;height:10px;border-radius:50%}
  small,.note {display:block;color:var(--muted);font-size:12px}
  .note {margin-top:3px;color:var(--ink);font-size:13px;white-space:pre-line}
  .links {border-top:1px solid var(--line)}
  .links a:only-child {width:100%}
</style>
