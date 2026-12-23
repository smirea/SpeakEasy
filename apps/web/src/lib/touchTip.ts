const holdMs = 380;
const shownMs = 4000;
const slip = 10;

let dismiss: (() => void) | undefined;

function show(node: HTMLElement) {
  dismiss?.();
  const tip = document.createElement("div");
  tip.className = "touch-tip";
  tip.textContent = node.title;
  tip.popover = "manual";
  document.body.append(tip);
  tip.showPopover();
  const target = node.getBoundingClientRect();
  const left = target.left + target.width / 2 - tip.offsetWidth / 2;
  const above = target.top - tip.offsetHeight - 8;
  tip.style.left = Math.max(8, Math.min(left, window.innerWidth - tip.offsetWidth - 8)) + "px";
  tip.style.top = (above < 8 ? target.bottom + 8 : above) + "px";
  const ended = new AbortController();
  const timer = setTimeout(() => dismiss?.(), shownMs);
  dismiss = () => {
    clearTimeout(timer);
    ended.abort();
    tip.remove();
    dismiss = undefined;
  };
  // The tap that opened it is still going when it was a hold, so only the next one closes it.
  document.addEventListener("pointerdown", () => dismiss?.(), { capture: true, signal: ended.signal });
  document.addEventListener("scroll", () => dismiss?.(), { capture: true, signal: ended.signal });
}

/**
 * Shows an element's `title` to a finger, which can't hover. A button already answers a tap, so there it takes holding
 * the button down. Anything else shows it on a tap.
 */
export function touchTip(node: HTMLElement) {
  const holds = !!node.closest("button, a");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let from: PointerEvent | undefined;
  let held = false;
  const stop = () => clearTimeout(timer);
  const events = new AbortController();
  const { signal } = events;
  // Holding would otherwise also start a text selection.
  if (holds) node.style.setProperty("-webkit-user-select", "none");
  node.addEventListener("pointerdown", event => {
    from = event;
    held = false;
    if (!holds || event.pointerType !== "touch" || !node.title) return;
    timer = setTimeout(() => {
      held = true;
      show(node);
    }, holdMs);
  }, { signal });
  node.addEventListener("pointermove", event => {
    if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > slip) stop();
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) node.addEventListener(type, stop, { signal });
  node.addEventListener("contextmenu", event => { if (from?.pointerType === "touch") event.preventDefault(); }, { signal });
  node.addEventListener("click", event => {
    if (held) {
      // Letting go after reading must not also react or vote.
      held = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (!holds && from?.pointerType === "touch" && node.title) show(node);
  }, { capture: true, signal });
  return () => {
    stop();
    events.abort();
  };
}
