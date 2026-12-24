<script lang="ts" module>
  import type { Point } from "@repo/shared";

  export type Pin = Point & { id: string; label: string; name: string; color: string };
  export type Path = { points: Point[]; color: string };
</script>
<script lang="ts">
  import { untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { loadMaps, onMapsRefused, type GoogleLibrary, type GoogleMap } from "./googleMaps.ts";

  // A map with our own pins. It draws what it is given and says which pin was tapped.
  let { pins, paths = [], me, active, pick, fail, roam = false }: {
    pins: Pin[];
    paths?: Path[];
    /** Where the person looking is. */
    me?: Point;
    active?: string;
    pick: (id: string) => void;
    fail: () => void;
    /** Moves with one finger. Inside a conversation that finger scrolls the page. */
    roam?: boolean;
  } = $props();
  let node = $state<HTMLDivElement>(), layer = $state<HTMLDivElement>();
  let maps = $state.raw<GoogleLibrary>(), map = $state.raw<GoogleMap>();
  let spots = $state.raw<Record<string, { x: number; y: number }>>({});
  let theme = $state(document.documentElement.dataset.theme ?? "");
  let place = () => {};

  $effect(() => onMapsRefused(fail));
  // The map takes its colors when it is made.
  $effect(() => {
    const observer = new MutationObserver(() => (theme = document.documentElement.dataset.theme ?? ""));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  });
  $effect(() => {
    if (!node || !layer) return;
    void theme;
    const holder = document.createElement("div"), pinLayer = layer;
    holder.style.cssText = "position:absolute;inset:0";
    node.prepend(holder);
    let gone = false, overlay: (InstanceType<GoogleLibrary["OverlayView"]> & { draw(): void }) | undefined;
    loadMaps().then(library => {
      if (gone) return;
      const style = getComputedStyle(document.documentElement);
      const made = new library.Map(holder, {
        center: untrack(() => pins[0] ?? me ?? { lat: 0, lng: 0 }), zoom: 13, maxZoom: 19, disableDefaultUI: true, zoomControl: false, clickableIcons: false,
        keyboardShortcuts: false, gestureHandling: untrack(() => roam) ? "greedy" : "cooperative",
        colorScheme: style.colorScheme.includes("dark") ? "DARK" : "LIGHT", backgroundColor: style.getPropertyValue("--soft").trim(),
      });
      // Pins are ours, so they carry the app's colors and answer like its other buttons.
      overlay = Object.assign(new library.OverlayView(), {
        onAdd: () => void overlay!.getPanes()?.overlayMouseTarget.append(pinLayer),
        onRemove: () => pinLayer.remove(),
        draw() {
          const projection = overlay!.getProjection();
          if (!projection) return;
          const next: typeof spots = {};
          for (const pin of [...pins, ...(me ? [{ ...me, id: "me" }] : [])]) {
            const at = projection.fromLatLngToDivPixel(new library.LatLng(pin.lat, pin.lng));
            if (at) next[pin.id] = at;
          }
          spots = next;
        },
      });
      place = () => overlay!.draw();
      overlay.setMap(made);
      maps = library;
      map = made;
    }, () => gone || fail());
    return () => {
      gone = true;
      overlay?.setMap(null);
      if (map) maps?.event.clearInstanceListeners(map);
      map = undefined;
      holder.remove();
    };
  });
  // Another set of places brings its own frame. A new position for the reader only adds a dot.
  $effect(() => {
    if (!map || !maps) return;
    void node?.clientWidth;
    if (!pins.length) return;
    const bounds = new maps.LatLngBounds();
    // One place, or a few on the same corner, still show the neighborhood around them.
    for (const { lat, lng } of pins) for (const by of [-0.004, 0.004]) bounds.extend({ lat: lat + by, lng: lng + by });
    map.fitBounds(bounds, { top: 58, right: 44, bottom: 30, left: 44 });
    untrack(() => place());
  });
  $effect(() => {
    void me;
    untrack(() => place());
    if (me) untrack(() => map)?.panTo(me);
  });
  $effect(() => {
    if (!map || !maps) return;
    const lines = paths.map(path => new maps!.Polyline({ map, path: path.points, strokeColor: resolve(path.color), strokeWeight: 4, strokeOpacity: 0.9, clickable: false }));
    return () => { for (const line of lines) line.setMap(null); };
  });
  // A line on the canvas can't read a CSS variable.
  function resolve(color: string) {
    const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
    return name ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() : color;
  }
  $effect(() => {
    const pin = pins.find(({ id }) => id === active);
    if (!pin || !map || !node) return;
    const spot = untrack(() => spots[pin.id]);
    const target = layer?.querySelector<HTMLElement>(`[data-pin="${pin.id}"]`)?.getBoundingClientRect(), box = node.getBoundingClientRect();
    // Only a pin near or past the edge moves the map.
    if (spot && target && target.left > box.left + 20 && target.right < box.right - 20 && target.top > box.top + 12 && target.bottom < box.bottom - 12) return;
    map.panTo(pin);
  });
  const zoom = (by: number) => map?.setZoom((map.getZoom() ?? 13) + by);
</script>

<div class="canvas" bind:this={node} {@attach feedback(undefined, () => ({ pins: pins.length, active, ready: !!map }))}>
  <div class="keep">
    <div class="layer" bind:this={layer}>
      {#each pins as pin (pin.id)}
        {@const spot = spots[pin.id]}
        {#if spot}
          <button class="pin" class:active={active === pin.id} data-pin={pin.id} style:left={spot.x + "px"} style:top={spot.y + "px"} style:--color={pin.color} style:--on={pin.color === "var(--accent)" ? "var(--accent-ink)" : undefined}
            aria-label={pin.name} onclick={event => { event.stopPropagation(); pick(pin.id); }}><b>{pin.label}</b><span>{pin.name}</span></button>
        {/if}
      {/each}
      {#if me && spots.me}<i class="me" style:left={spots.me.x + "px"} style:top={spots.me.y + "px"}></i>{/if}
    </div>
  </div>
  {#if map}
    <div class="zoom">
      {#each [[1, "Zoom in", "M12 5v14M5 12h14"], [-1, "Zoom out", "M5 12h14"]] as const as [by, label, path] (by)}
        <button aria-label={label} onclick={() => zoom(by)}><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d={path}/></svg></button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .canvas { position:relative; width:100%; height:100%; overflow:hidden; background:var(--soft); }
  .keep { display:contents; }
  .layer { position:absolute; left:0; top:0; }
  .canvas > .keep > .layer { visibility:hidden; }
  .pin { position:absolute; display:flex; align-items:center; translate:-50% -50%; z-index:1; font-family:var(--font); font-weight:500; cursor:pointer; }
  .pin b {
    display:grid; place-items:center; min-width:26px; height:26px; border-radius:50%; background:var(--color); color:var(--on,#fff); box-shadow:0 0 0 2px var(--surface),0 2px 7px #0006;
    font-size:12.5px; font-weight:700; font-variant-numeric:tabular-nums; transition:scale 170ms var(--ease-settle);
  }
  .pin span { position:absolute; top:calc(100% + 5px); left:50%; translate:-50% 0; width:max-content; max-width:150px; padding:2px 6px; background:var(--surface); color:var(--ink); font-size:11.5px; font-weight:600; line-height:1.35; text-align:center; opacity:0; pointer-events:none; transition:opacity 110ms; }
  .active { z-index:3; }
  .active b { scale:1.3; }
  .active span { opacity:1; top:calc(100% + 9px); }
  @media(hover:hover) { .pin:hover { z-index:4; b { scale:1.18; } span { opacity:1; } } }
  .me { position:absolute; translate:-50% -50%; width:16px; height:16px; border:3px solid #fff; border-radius:50%; background:#2f7cf6; box-shadow:0 1px 6px #0007; }
  .zoom { position:absolute; right:0; bottom:26px; display:none; flex-direction:column; background:var(--surface); }
  .zoom button { display:grid; place-items:center; width:32px; height:32px; color:var(--dim); }
  .zoom button:hover { color:var(--accent); }
  .zoom button + button { border-top:1px solid var(--line); }
  @media(hover:hover) { .zoom { display:flex; } }
</style>
