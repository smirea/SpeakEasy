import { tick } from "svelte";

/** A popover by its anchor that opens when the mouse rests on it. Call it while the component is being made. */
export function hoverCard({ anchor, card, enabled, openDelay, closeDelay }: {
  anchor: () => HTMLElement | undefined;
  card: () => HTMLElement | undefined;
  enabled: () => unknown;
  openDelay: number;
  closeDelay: number;
}) {
  let open = $state(false);
  let pos = $state({ left: 0, top: 0, below: false });
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clearTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function place() {
    const from = anchor(), tip = card();
    if (!from || !tip) return;
    const rect = from.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const gap = 7;
    const below = rect.top < height + gap + 12 && window.innerHeight - rect.bottom > rect.top;
    const top = below ? Math.min(window.innerHeight - height - 8, rect.bottom + gap) : Math.max(8, rect.top - height - gap);
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    pos = { left, top, below };
  }

  async function showNow() {
    clearTimer();
    if (!enabled()) return;
    if (!open) {
      open = true;
      await tick();
    }
    const tip = card();
    if (!open || !tip) return;
    try {
      if (tip.showPopover && !tip.matches(":popover-open")) tip.showPopover();
    } catch {}
    place();
  }

  function hideNow() {
    clearTimer();
    if (!open) return;
    const tip = card();
    try {
      if (tip?.hidePopover && tip.matches(":popover-open")) tip.hidePopover();
    } catch {}
    open = false;
  }

  $effect(() => () => clearTimer());

  return {
    get open() { return open; },
    get pos() { return pos; },
    clearTimer,
    place,
    showNow,
    hideNow,
    scheduleOpen() {
      if (!enabled()) return;
      clearTimer();
      timer = setTimeout(() => void showNow(), openDelay);
    },
    scheduleClose() {
      clearTimer();
      timer = setTimeout(hideNow, closeDelay);
    },
    handleKey(event: KeyboardEvent) {
      if (open && event.key === "Escape") {
        event.preventDefault();
        hideNow();
      }
    },
  };
}
