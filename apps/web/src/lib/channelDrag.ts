// Keep the links in place until drop so the captured pointer stays on its original link.
export function startChannelDrag(
  event: PointerEvent & { currentTarget: HTMLAnchorElement },
  scroller: HTMLElement,
  drop: (index: number) => void,
) {
  if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (event.pointerType === "touch" && !(event.target as Element).closest(".grip")) return;
  const row: HTMLAnchorElement = event.currentTarget;
  const list = row.parentElement!;
  const rows = Array.from(list.children) as HTMLElement[];
  if (rows.length < 2) return;
  const from = rows.indexOf(row);
  const step = rows[1].offsetTop - rows[0].offsetTop;
  if (step <= 0) return;
  const scroll = scroller.scrollTop;
  const listeners = new AbortController();
  const { signal } = listeners;
  let pointer: PointerEvent = event;
  let active = false;
  let frame = 0;
  let target = from;

  function preview(scrollEdges = false) {
    const { clientX: x, clientY: y } = pointer;
    const bounds = list.getBoundingClientRect();
    const { top, bottom } = scroller.getBoundingClientRect();
    const inside = x >= bounds.left - 12 && x <= bounds.right + 12 &&
      y >= Math.max(bounds.top, top) - 12 && y <= Math.min(bounds.bottom, bottom) + 12;

    if (inside && scrollEdges) {
      // Stop at the first and last channels, before scrolling into the other sections.
      const up = Math.max(-12, (y - top - 32) / 3, bounds.top - top);
      const down = Math.min(12, (y - bottom + 32) / 3, bounds.bottom - bottom);
      const delta = Math.min(0, up) || Math.max(0, down);
      if (delta) {
        const before = scroller.scrollTop;
        scroller.scrollTop += delta;
        if (scroller.scrollTop !== before) frame = requestAnimationFrame(draw);
      }
    }
    const distance = y - event.clientY + scroller.scrollTop - scroll;
    const offset = inside ? Math.max(-from * step, Math.min((rows.length - 1 - from) * step, distance)) : 0;
    const to = from + Math.round(offset / step);
    row.style.translate = `0 ${offset}px`;
    if (to === target) return to;
    target = to;
    for (const [index, sibling] of rows.entries()) {
      if (index === from) continue;
      const shift = index > from && index <= to ? -step : index < from && index >= to ? step : 0;
      sibling.style.translate = `0 ${shift}px`;
    }
    return to;
  }

  function draw() {
    frame = 0;
    if (!row.isConnected) return finish();
    preview(true);
  }

  function finish(to = from) {
    listeners.abort();
    cancelAnimationFrame(frame);
    if (!active) return;
    delete row.dataset.dragging;
    for (const sibling of rows) sibling.style.removeProperty("translate");
    if (to !== from) drop(to);
  }

  try {
    row.setPointerCapture(event.pointerId);
  } catch {
    /* Synthetic or canceled pointer events cannot be captured. */
  }
  row.addEventListener("pointermove", e => {
    if (e.pointerId !== event.pointerId) return;
    pointer = e;
    if (!active) {
      if (Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return;
      active = true;
      row.dataset.dragging = "";
    }
    if (!frame) frame = requestAnimationFrame(draw);
  }, { signal });
  row.addEventListener("pointerup", e => {
    if (e.pointerId !== event.pointerId) return;
    pointer = e;
    finish(active ? preview() : from);
  }, { signal });
  function cancel(e: PointerEvent) {
    if (e.pointerId === event.pointerId) finish();
  }
  row.addEventListener("pointercancel", cancel, { signal });
  row.addEventListener("lostpointercapture", cancel, { signal });
  window.addEventListener("blur", () => finish(), { signal });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      e.preventDefault();
      finish();
    }
  }, { signal });

  // A click follows pointerup even when capture ended with a cancelled drag.
  return () => active;
}
