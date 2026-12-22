import { expect, test } from "bun:test";
import { dragPosition, type DragBox } from "./drag.ts";

test("Variable-height drag places items across sibling midpoints without exceeding container bounds", () => {
  // Three sections of heights 40, 400, 40 with a 48px gap between them.
  const boxes: DragBox[] = [
    { top: 0, height: 40 },
    { top: 88, height: 400 },
    { top: 536, height: 40 },
  ];

  // Dragging short item 0 down across tall item 1's midpoint (288) shifts item 1 up by 88px.
  expect(dragPosition(boxes, 0, 247, true)).toEqual({ offset: 247, to: 0, shifts: [0, 0, 0] });
  expect(dragPosition(boxes, 0, 248, true)).toEqual({ offset: 248, to: 1, shifts: [0, -88, 0] });
  // Clamps to the container bottom (576 - 40 = 536) and shifts both siblings up.
  expect(dragPosition(boxes, 0, 900, true)).toEqual({ offset: 536, to: 2, shifts: [0, -88, -88] });

  // Dragging tall item 1 up past short item 0's midpoint (20) shifts item 0 down by 448px.
  expect(dragPosition(boxes, 1, -68, true)).toEqual({ offset: -68, to: 0, shifts: [448, 0, 0] });
  expect(dragPosition(boxes, 1, -400, true)).toEqual({ offset: -88, to: 0, shifts: [448, 0, 0] });

  // Dragging tall item 1 down past short item 2's midpoint (556) shifts item 2 up by 448px.
  expect(dragPosition(boxes, 1, 68, true)).toEqual({ offset: 68, to: 2, shifts: [0, 0, -448] });
  expect(dragPosition(boxes, 1, 400, true)).toEqual({ offset: 88, to: 2, shifts: [0, 0, -448] });

  // Leaving the drop region resets offset and sibling shifts cleanly.
  expect(dragPosition(boxes, 1, 68, false)).toEqual({ offset: 0, to: 1, shifts: [0, 0, 0] });
});
