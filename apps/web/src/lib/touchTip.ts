const holdMs = 380;
const hoverMs = 140;
const shownMs = 4000;
const slip = 10;

let dismiss: (() => void) | undefined;
let showing: HTMLElement | undefined;

const words = (node: HTMLElement) => node.title || node.ariaLabel || "";

function show(node: HTMLElement) {
  dismiss?.();
  const tip = document.createElement("div");
  tip.className = "touch-tip";
  tip.textContent = words(node);
  tip.popover = "manual";
  document.body.append(tip);
  showing = node;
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
    dismiss = showing = undefined;
  };
  // The tap that opened it is still going when it was a hold, so only the next one closes it.
  document.addEventListener("pointerdown", () => dismiss?.(), { capture: true, signal: ended.signal });
  document.addEventListener("scroll", () => dismiss?.(), { capture: true, signal: ended.signal });
}

/**
 * Says what a button is for. Without a `title`, its `aria-label` shows as soon as a mouse rests on it. A finger can't
 * hover: it holds a button down, which already answers a tap, and taps anything else.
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
  node.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse" || node.title) return;
    stop();
    timer = setTimeout(() => show(node), hoverMs);
  }, { signal });
  node.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") dismiss?.(); }, { signal });
  node.addEventListener("pointerdown", event => {
    from = event;
    held = false;
    stop();
    if (!holds || event.pointerType !== "touch" || !words(node)) return;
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
    } else if (!holds && from?.pointerType === "touch" && words(node)) show(node);
  }, { capture: true, signal });
  return () => {
    stop();
    if (showing === node) dismiss?.();
    events.abort();
  };
}
