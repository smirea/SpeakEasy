import { dragPosition, type DragBox } from "@repo/shared";

let activeTouchDrag = false;

/**
 * Registers a non-passive `touchmove` listener at mount time so iOS Safari and Chrome
 * honor `preventDefault()` once a touch long-press reorder drag activates mid-gesture.
 */
export function touchHoldDrag(node: HTMLElement) {
  const onTouchMove = (e: TouchEvent) => {
    if (activeTouchDrag) e.preventDefault();
  };
  node.addEventListener("touchmove", onTouchMove, { passive: false });
  return () => node.removeEventListener("touchmove", onTouchMove);
}

export type ReorderDragOptions = {
  /** Element to move among its siblings. Defaults to `event.currentTarget`. */
  row?: HTMLElement;
  /** Scroll container that encloses the list. */
  scroller: HTMLElement;
  /** Direction the rows are laid out in. Defaults to `y`. */
  axis?: "x" | "y";
  /** Selector required on touch pointers so normal vertical scrolling still works. Pass `null` to drag the row directly (via a 300ms long press on touch). */
  grip?: string | null;
  /** Selector for nested interactive controls that should never initiate a drag. */
  ignore?: string;
  /** Called once the pointer passes the drag threshold. */
  onStart?: () => void;
  /** Called on drop when the index changed. */
  drop: (index: number) => void;
};

/**
 * Starts a pointer-driven reorder drag. Keeps DOM elements in place until drop,
 * delays pointer capture until movement passes the drag threshold so nested clicks still work,
 * and returns a function reporting whether a drag occurred (for suppressing trailing clicks).
 */
export function startReorderDrag(
  event: PointerEvent & { currentTarget: HTMLElement },
  { row = event.currentTarget, scroller, axis = "y", grip = ".grip", ignore, onStart, drop }: ReorderDragOptions,
) {
  if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const targetEl = event.target as Element | null;
  if (ignore && targetEl?.closest(ignore)) return;
  if (event.pointerType === "touch" && grip && !targetEl?.closest(grip)) return;
  const x = axis === "x";
  const edge = x ? "scrollLeft" : "scrollTop";
  const list = row.parentElement;
  if (!list) return;
  const rows = Array.from(list.children) as HTMLElement[];
  if (rows.length < 2) return;
  const from = rows.indexOf(row);
  if (from < 0) return;
  const boxes: DragBox[] = rows.map(el =>
    x ? { top: el.offsetLeft, height: el.offsetWidth } : { top: el.offsetTop, height: el.offsetHeight },
  );
  if (boxes[1].top <= boxes[0].top) return;

  const touchHold = event.pointerType === "touch" && !grip;
  const scroll = scroller[edge];
  const listeners = new AbortController();
  const { signal } = listeners;
  let pointer: PointerEvent = event;
  let active = false;
  let frame = 0;
  let hold: ReturnType<typeof setTimeout> | undefined;
  let target = from;

  function activate() {
    if (active || !row.isConnected) return;
    clearTimeout(hold);
    hold = undefined;
    active = true;
    if (touchHold) activeTouchDrag = true;
    onStart?.();
    window.getSelection()?.removeAllRanges();
    row.dataset.dragging = "";
    try {
      row.setPointerCapture(event.pointerId);
    } catch {
      /* Synthetic or canceled pointer events cannot be captured. */
    }
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function span(el: HTMLElement) {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    return x ? { start: left, end: right, near: top, far: bottom } : { start: top, end: bottom, near: left, far: right };
  }

  function preview(scrollEdges = false) {
    const along = x ? pointer.clientX : pointer.clientY;
    const across = x ? pointer.clientY : pointer.clientX;
    const bounds = span(list!);
    const view = span(scroller);
    const inside =
      across >= Math.min(bounds.near, view.near) - 36 &&
      across <= Math.max(bounds.far, view.far) + 36 &&
      along >= Math.max(bounds.start, view.start) - 36 &&
      along <= Math.min(bounds.end, view.end) + 36;

    if (inside && scrollEdges) {
      // Stop at the first and last items, before scrolling into other sections.
      const up = Math.max(-16, (along - view.start - 40) / 3, bounds.start - view.start);
      const down = Math.min(16, (along - view.end + 40) / 3, bounds.end - view.end);
      const delta = Math.min(0, up) || Math.max(0, down);
      if (delta) {
        const before = scroller[edge];
        scroller[edge] += delta;
        if (scroller[edge] !== before) frame = requestAnimationFrame(draw);
      }
    }

    const distance = along - (x ? event.clientX : event.clientY) + scroller[edge] - scroll;
    const { offset, to, shifts } = dragPosition(boxes, from, distance, inside);
    row.style.translate = x ? `${offset}px 0` : `0 ${offset}px`;
    if (to === target) return to;
    target = to;
    for (const [index, sibling] of rows.entries()) {
      if (index === from) continue;
      sibling.style.translate = x ? `${shifts[index]}px 0` : `0 ${shifts[index]}px`;
    }
    return to;
  }

  function draw() {
    frame = 0;
    if (!row.isConnected) return finish();
    preview(true);
  }

  function finish(to = from) {
    clearTimeout(hold);
    hold = undefined;
    if (touchHold) activeTouchDrag = false;
    listeners.abort();
    cancelAnimationFrame(frame);
    if (!active) return;
    delete row.dataset.dragging;
    for (const sibling of rows) sibling.style.removeProperty("translate");
    if (to !== from) drop(to);
  }

  if (touchHold) {
    hold = setTimeout(activate, 300);
    // Cancel the hold if the container scrolls before activation; mount-time `touchHoldDrag` blocks scroll once active.
    scroller.addEventListener("scroll", () => {
      if (!active) finish();
    }, { signal, passive: true });
    window.addEventListener("contextmenu", e => e.preventDefault(), { signal });
  }

  window.addEventListener("pointermove", e => {
    if (e.pointerId !== event.pointerId) return;
    pointer = e;
    if (!active) {
      if (Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return;
      // Moving before the long-press completes means the user is scrolling, not reordering.
      if (touchHold) return finish();
      activate();
      return;
    }
    if (!frame) frame = requestAnimationFrame(draw);
  }, { signal });
  window.addEventListener("pointerup", e => {
    if (e.pointerId !== event.pointerId) return;
    pointer = e;
    finish(active && row.isConnected ? preview() : from);
  }, { signal });
  function cancel(e: PointerEvent) {
    if (e.pointerId === event.pointerId) finish();
  }
  window.addEventListener("pointercancel", cancel, { signal });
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
