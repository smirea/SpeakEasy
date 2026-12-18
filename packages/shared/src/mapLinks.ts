import type { MapPin } from "./index.ts";

export function shortlistLinks(pins: MapPin[]) {
  const links: { url: string; first: number; last: number }[] = [];
  const ids = [...new Set(pins.map(pin => pin.placeId))];
  const prefix = "https://www.google.com/maps/@?api=1&map_action=shortlist&place_ids=";
  // Google accepts up to 20 IDs and 2,048 characters, whichever comes first.
  for (const [i, id] of ids.entries()) {
    const last = links.at(-1);
    if (!last || last.last - last.first >= 19 || last.url.length + 1 + id.length > 2048) {
      links.push({ url: prefix + id, first: i + 1, last: i + 1 });
    } else {
      last.url += "," + id;
      last.last++;
    }
  }
  return links;
}
