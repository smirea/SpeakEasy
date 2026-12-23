import { decodeLine, type Leg, type Point, type ViewGroup, type ViewRow } from "@repo/shared";
import type { BlockHost } from "./host.ts";
import type { Path } from "./MapCanvas.svelte";

const spot = (row: ViewRow): (Point & { id: string }) | undefined =>
  row.item?.lat !== undefined && row.item.lng !== undefined ? { id: row.id, lat: row.item.lat, lng: row.item.lng } : undefined;

/** The way from each stop to the next one, by the row it starts from. It fills in once the server answered. */
export function useLegs(room: () => BlockHost, groups: () => ViewGroup[], on: () => boolean) {
  let legs = $state.raw<Record<string, { leg: Leg; to: Point; from: Point }>>({});
  // The trip changes with every vote. Only another order of stops asks again.
  const routes = $derived(JSON.stringify(on() ? groups().map(group => group.rows.flatMap(row => spot(row) ?? [])).filter(stops => stops.length > 1) : []));
  $effect(() => {
    let gone = false;
    for (const stops of JSON.parse(routes) as (Point & { id: string })[][])
      room().legs(stops).then(found => {
        if (gone) return;
        legs = { ...legs, ...Object.fromEntries(found.flatMap((leg, i) => (leg ? [[stops[i].id, { leg, from: stops[i], to: stops[i + 1] }]] : []))) };
      }, () => {});
    return () => {
      gone = true;
      legs = {};
    };
  });
  return {
    after: (row: ViewRow) => legs[row.id]?.leg,
    path: (group: ViewGroup, color: string): Path[] => group.rows.flatMap(row => {
      const way = legs[row.id];
      return way ? [{ color, points: way.leg.line ? decodeLine(way.leg.line) : [way.from, way.to] }] : [];
    }),
  };
}
