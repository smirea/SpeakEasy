export type DragBox = { top: number; height: number };

/**
 * Computes the clamped translate offset, target drop index, and sibling vertical shifts
 * for reordering a vertical list of uniform or variable-height rows.
 */
export function dragPosition(
  boxes: readonly DragBox[],
  from: number,
  distance: number,
  inside: boolean,
): { offset: number; to: number; shifts: number[] } {
  const count = boxes.length;
  const shifts = Array.from({ length: count }, () => 0);
  if (!inside || count < 2 || from < 0 || from >= count) {
    return { offset: 0, to: from, shifts };
  }
  const first = boxes[0];
  const last = boxes[count - 1];
  const self = boxes[from];
  const gap = boxes[1].top - (first.top + first.height);
  const minOffset = first.top - self.top;
  const maxOffset = last.top + last.height - (self.top + self.height);
  const offset = Math.max(minOffset, Math.min(maxOffset, distance));

  let to = from;
  if (offset > 0) {
    const bottom = self.top + self.height + offset;
    while (to + 1 < count && bottom >= boxes[to + 1].top + boxes[to + 1].height / 2) to++;
  } else if (offset < 0) {
    const top = self.top + offset;
    while (to - 1 >= 0 && top <= boxes[to - 1].top + boxes[to - 1].height / 2) to--;
  }

  const shift = self.height + gap;
  for (let i = 0; i < count; i++) {
    if (i === from) continue;
    if (i > from && i <= to) shifts[i] = -shift;
    else if (i < from && i >= to) shifts[i] = shift;
  }
  return { offset, to, shifts };
}
