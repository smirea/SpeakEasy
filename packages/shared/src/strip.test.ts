import { expect, test } from "bun:test";
import { nextStripOffset, stripEdges } from "./strip.ts";

test("A horizontal strip steps forward to the first clipped item and backward symmetrically across variable-width items", () => {
  // Three 260px items with 14px gaps inside a 400px viewport (maxScroll = 408)
  const medium = [
    { left: 0, right: 260 },
    { left: 274, right: 534 },
    { left: 548, right: 808 },
  ];
  expect(nextStripOffset(medium, 0, 400, 408, 1)).toBe(274);
  expect(nextStripOffset(medium, 274, 400, 408, 1)).toBe(408);
  expect(nextStripOffset(medium, 408, 400, 408, 1)).toBe(408);
  expect(nextStripOffset(medium, 408, 400, 408, -1)).toBe(274);
  expect(nextStripOffset(medium, 274, 400, 408, -1)).toBe(0);
  expect(nextStripOffset(medium, 0, 400, 408, -1)).toBe(0);

  // Small 80px items with 14px gaps step by a full visible page in both directions
  const compact = Array.from({ length: 8 }, (_, i) => ({ left: i * 94, right: i * 94 + 80 }));
  expect(nextStripOffset(compact, 0, 400, 338, 1)).toBe(338);
  expect(nextStripOffset(compact, 338, 400, 338, -1)).toBe(0);

  // Items wider than the viewport still advance to the next item instead of stalling
  const wide = [
    { left: 0, right: 600 },
    { left: 614, right: 1214 },
  ];
  expect(nextStripOffset(wide, 0, 400, 814, 1)).toBe(614);
  expect(nextStripOffset(wide, 614, 400, 814, 1)).toBe(814);
  expect(nextStripOffset(wide, 614, 400, 814, -1)).toBe(0);
});

test("Strip boundary flags hide scroll affordances when content fits or rests at an end", () => {
  expect(stripEdges(0, 400, 400)).toEqual({ maxScroll: 0, overflows: false, atStart: true, atEnd: true });
  expect(stripEdges(0, 400, 808)).toEqual({ maxScroll: 408, overflows: true, atStart: true, atEnd: false });
  expect(stripEdges(200, 400, 808)).toEqual({ maxScroll: 408, overflows: true, atStart: false, atEnd: false });
  expect(stripEdges(408, 400, 808)).toEqual({ maxScroll: 408, overflows: true, atStart: false, atEnd: true });
});
