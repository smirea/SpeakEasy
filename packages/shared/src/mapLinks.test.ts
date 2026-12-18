import { expect, test } from "bun:test";
import { shortlistLinks } from "./mapLinks.ts";

test("Every distinct pin opens in order without exceeding either Google Maps URL limit", () => {
  const pins = Array.from({ length: 43 }, (_, i) => ({ name: "Stop", placeId: "ChIJ" + i }));
  pins.push(pins[0], { name: "Last", placeId: "X".repeat(1900) }, { name: "End", placeId: "Y".repeat(200) });
  const ids = shortlistLinks(pins).flatMap(({ url }) => {
    expect(url.length).toBeLessThanOrEqual(2048);
    const batch = new URL(url).searchParams.get("place_ids")!.split(",");
    expect(batch.length).toBeLessThanOrEqual(20);
    return batch;
  });
  expect(ids).toEqual([...new Set(pins.map(p => p.placeId))]);
});
