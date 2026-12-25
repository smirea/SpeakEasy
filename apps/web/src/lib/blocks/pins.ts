import { pinLabel, type Point, type ViewRow } from "@repo/shared";

export type Pin = Point & { id: string; label: string; name: string; rating?: number; color: string; proposed?: true };

/** The places of some rows as pins, each once. */
export function pinsOf(rows: { row: ViewRow; color?: string }[]) {
  const pins = new Map<string, Pin>();
  for (const { row, color = "var(--accent)" } of rows) {
    const { item, pin, name } = row;
    if (pin && item?.lat !== undefined && item.lng !== undefined && !pins.has(item.id)) pins.set(item.id, { id: item.id, lat: item.lat, lng: item.lng, label: pinLabel(row), name, rating: item.rating, color, ...(row.proposed && { proposed: true as const }) });
  }
  return [...pins.values()];
}
