import type { Point, ViewRow } from "@repo/shared";

export type Pin = Point & { id: string; label: string; name: string; rating?: number; color: string };

/** The places of some rows as pins, each once. */
export function pinsOf(rows: { row: ViewRow; color?: string }[]) {
  const pins = new Map<string, Pin>();
  for (const { row: { item, pin, name }, color = "var(--accent)" } of rows)
    if (pin && item?.lat !== undefined && item.lng !== undefined && !pins.has(item.id)) pins.set(item.id, { id: item.id, lat: item.lat, lng: item.lng, label: String(pin), name, rating: item.rating, color });
  return [...pins.values()];
}
