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

/** An X, an arrow or a paper plane says enough by itself. */
const obvious = /^(send|save edit|close|back$|next$|previous$|dismiss|cancel|discard)/i;
/** What to say about a control the mouse rests on: any icon without words beside it, and whatever `touchTip` marks. */
function tipped(event: Event, over: HTMLElement | undefined) {
  const path = event.composedPath().filter((node): node is HTMLElement => node instanceof HTMLElement);
  const node = path.find(node => node.matches("[data-tip], button, a, [role=button]"));
  // Another part of the same control, whose title is put away while it shows.
  if (node && node === over) return node;
  // `.bubble` draws its own.
  if (!node || node.matches(".bubble")) return;
  if (node.dataset.tip !== undefined && node.title) return node;
  const iconOnly = !!node.querySelector("svg") && !/\p{L}/u.test(node.textContent);
  return iconOnly && words(node) && !obvious.test(node.ariaLabel || node.title) ? node : undefined;
}
/** Every icon button in `root` says what it does as soon as a mouse rests on it. A shadow root needs a call of its own. */
export function hoverTips(root: Document | ShadowRoot) {
  let over: HTMLElement | undefined, title = "", timer: ReturnType<typeof setTimeout> | undefined;
  const events = new AbortController(), options = { signal: events.signal, capture: true, passive: true };
  const leave = () => {
    clearTimeout(timer);
    if (over && title && !over.title) over.title = title;
    if (over && showing === over) dismiss?.();
    over = undefined;
    title = "";
  };
  root.addEventListener("pointerover", event => {
    const node = (event as PointerEvent).pointerType === "mouse" ? tipped(event, over) : undefined;
    if (node === over) return;
    leave();
    if (!node) return;
    over = node;
    timer = setTimeout(() => {
      if (!node.isConnected) return;
      show(node);
      // The browser would show the same words again a moment later.
      title = node.title;
      node.removeAttribute("title");
    }, hoverMs);
  }, options);
  root.addEventListener("pointerout", event => {
    // Out of the window, or out of a shadow root, which hears nothing of what the mouse enters next.
    const next = (event as PointerEvent).relatedTarget;
    if (!(next instanceof Node && root.contains(next))) leave();
  }, options);
  root.addEventListener("pointerdown", () => clearTimeout(timer), options);
  return () => { leave(); events.abort(); };
}

/** For a finger, which can't hover: it holds a button down, which already answers a tap, and taps anything else. */
export function touchTip(node: HTMLElement) {
  const holds = !!node.closest("button, a");
  node.dataset.tip = "";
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
