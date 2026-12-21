export type StripStop = { left: number; right: number };

const EPS = 4;

export function stripEdges(scrollLeft: number, clientWidth: number, scrollWidth: number) {
  const maxScroll = Math.max(0, scrollWidth - clientWidth);
  const overflows = maxScroll > 2;
  const atStart = !overflows || scrollLeft <= 2;
  const atEnd = !overflows || scrollLeft >= maxScroll - 2;
  return { maxScroll, overflows, atStart, atEnd };
}

/**
 * Compute the next horizontal scroll offset for a strip of variable-width items.
 * Steps forward to the first item not yet fully visible, and backward symmetrically
 * so the item just off the left edge lands cleanly within view.
 */
export function nextStripOffset(
  stops: readonly StripStop[],
  current: number,
  viewport: number,
  maxScroll: number,
  direction: -1 | 1,
): number {
  if (maxScroll <= 1 || viewport <= 0) return 0;
  const origin = Math.max(0, Math.min(maxScroll, current));

  if (direction === 1) {
    if (origin >= maxScroll - 2) return maxScroll;
    const next = stops.find(stop => stop.left > origin + EPS && stop.right > origin + viewport + 2);
    if (next) return Math.min(maxScroll, Math.max(0, Math.round(next.left)));
    const after = stops.find(stop => stop.left > origin + EPS);
    if (after) return Math.min(maxScroll, Math.round(after.left));
    return maxScroll;
  }

  if (origin <= 2) return 0;
  let prevIndex = -1;
  for (let i = stops.length - 1; i >= 0; i--) {
    if (stops[i].left < origin - EPS) {
      prevIndex = i;
      break;
    }
  }
  if (prevIndex === -1) return 0;

  const prev = stops[prevIndex];
  for (let i = 0; i <= prevIndex; i++) {
    if (prev.right - stops[i].left <= viewport + 2) {
      return Math.max(0, Math.round(stops[i].left));
    }
  }
  return Math.max(0, Math.round(prev.left));
}
