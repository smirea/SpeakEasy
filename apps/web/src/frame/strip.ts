import { nextStripOffset, stripEdges } from "@repo/shared/strip";

const styles = `
:host { display: block; position: relative; min-width: 0; }
.track {
  display: flex;
  gap: var(--strip-gap, 14px);
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x proximity;
  scroll-behavior: smooth;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  padding-block: 2px;
  /* On the track, because Tailwind's margin reset overrides the host. */
  margin-inline: calc(-1 * var(--strip-start, 0px)) calc(-1 * var(--strip-end, 0px));
  padding-inline: var(--strip-start, 0px) var(--strip-end, 0px);
  scroll-padding-inline: var(--strip-start, 0px) var(--strip-end, 0px);
  outline: none;
}
.track::-webkit-scrollbar { display: none; }
.track:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 8px; }
.track[data-fade="right"] {
  mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
}
.track[data-fade="left"] {
  mask-image: linear-gradient(to left, #000 calc(100% - 28px), transparent);
}
.track[data-fade="both"] {
  mask-image: linear-gradient(to right, transparent, #000 24px, #000 calc(100% - 24px), transparent);
}
::slotted(*) {
  flex: 0 0 auto;
  scroll-snap-align: var(--strip-align, start);
  scroll-snap-stop: normal;
  width: var(--strip-item, min(280px, 78%));
  max-width: 100%;
  min-width: 0;
}
.nav {
  position: absolute;
  top: 50%;
  translate: 0 -50%;
  z-index: 2;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 999px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: var(--ink);
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent);
  box-shadow: 0 4px 14px rgb(0 0 0 / .22);
  transition: opacity 140ms var(--ease-out-fast, ease-out),
    scale 160ms var(--ease-settle, ease-out),
    background-color 120ms,
    border-color 120ms;
}
.nav.prev { left: calc(8px - var(--strip-start, 0px)); }
.nav.next { right: calc(8px - var(--strip-end, 0px)); }
.nav:hover { background: var(--surface); border-color: color-mix(in srgb, var(--ink) 26%, transparent); scale: 1.05; }
.nav:active { scale: .92; transition-duration: 65ms; }
.nav:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.nav[hidden] { display: grid; opacity: 0; pointer-events: none; scale: .88; }
.nav svg { width: 16px; height: 16px; pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .track { scroll-behavior: auto; }
  .nav { transition: none; }
}
`;

const chevronLeft =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
const chevronRight =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

let sharedSheet: CSSStyleSheet | undefined;
function getSheet() {
  if (!sharedSheet) {
    sharedSheet = new CSSStyleSheet();
    sharedSheet.replaceSync(styles);
  }
  return sharedSheet;
}

class SpeakeasyStrip extends HTMLElement {
  static observedAttributes = ["gap", "item-width", "align", "label"];

  #track: HTMLDivElement;
  #slot: HTMLSlotElement;
  #prev: HTMLButtonElement;
  #next: HTMLButtonElement;
  #observer?: ResizeObserver;
  #observed = new Set<Element>();
  #pendingTarget: number | null = null;
  #pendingTimer?: ReturnType<typeof setTimeout>;
  #raf?: number;
  #start = 0;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    shadow.adoptedStyleSheets = [getSheet()];

    this.#track = document.createElement("div");
    this.#track.className = "track";
    this.#track.setAttribute("role", "region");
    this.#track.setAttribute("aria-label", "Scrollable items");
    this.#slot = document.createElement("slot");
    this.#track.append(this.#slot);

    this.#prev = this.#button("prev", "Scroll left", chevronLeft, -1);
    this.#next = this.#button("next", "Scroll right", chevronRight, 1);

    shadow.append(this.#track, this.#prev, this.#next);

    this.#track.addEventListener("scroll", this.#onScroll, { passive: true });
    this.#track.addEventListener("scrollend", this.#clearPending, { passive: true });
    this.#track.addEventListener("wheel", this.#clearPending, { passive: true });
    this.#track.addEventListener("pointerdown", this.#clearPending, { passive: true });
    this.#track.addEventListener("touchstart", this.#clearPending, { passive: true });
    this.#track.addEventListener("keydown", this.#onKeyDown);
    this.#slot.addEventListener("slotchange", this.#onSlotChange);
  }

  connectedCallback() {
    this.#applyAttributes();
    this.#observer = new ResizeObserver(this.#scheduleSync);
    this.#observer.observe(this.#track);
    this.#observeChildren();
    this.addEventListener("load", this.#scheduleSync, true);
    window.addEventListener("themechange", this.#scheduleSync);
    window.addEventListener("load", this.#scheduleSync);
    this.#scheduleSync();
  }

  disconnectedCallback() {
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#observed.clear();
    this.removeEventListener("load", this.#scheduleSync, true);
    window.removeEventListener("themechange", this.#scheduleSync);
    window.removeEventListener("load", this.#scheduleSync);
    if (this.#raf !== undefined) cancelAnimationFrame(this.#raf);
    this.#clearPending();
  }

  refresh() {
    this.#observeChildren();
    this.#scheduleSync();
  }

  #onSlotChange = () => {
    this.#observeChildren();
    this.#scheduleSync();
  };

  #observeChildren() {
    if (!this.#observer) return;
    const current = new Set(this.#slot.assignedElements());
    for (const el of this.#observed) {
      if (!current.has(el)) {
        this.#observer.unobserve(el);
        this.#observed.delete(el);
      }
    }
    for (const el of current) {
      if (!this.#observed.has(el)) {
        this.#observer.observe(el);
        this.#observed.add(el);
      }
    }
  }

  attributeChangedCallback() {
    this.#applyAttributes();
    this.#scheduleSync();
  }

  #button(cls: string, label: string, icon: string, direction: -1 | 1) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `nav ${cls}`;
    btn.setAttribute("aria-label", label);
    btn.innerHTML = icon;
    btn.hidden = true;
    btn.disabled = true;
    btn.tabIndex = -1;
    btn.addEventListener("click", () => this.#step(direction));
    return btn;
  }

  #applyAttributes() {
    const setVar = (attr: string, prop: string) => {
      const value = this.getAttribute(attr)?.trim();
      if (value) this.style.setProperty(prop, value);
      else this.style.removeProperty(prop);
    };
    setVar("gap", "--strip-gap");
    setVar("item-width", "--strip-item");
    setVar("align", "--strip-align");
    this.#track.setAttribute("aria-label", this.getAttribute("label")?.trim() || "Scrollable items");
  }

  #clearPending = () => {
    this.#pendingTarget = null;
    if (this.#pendingTimer !== undefined) {
      clearTimeout(this.#pendingTimer);
      this.#pendingTimer = undefined;
    }
  };

  #onScroll = () => {
    if (this.#pendingTarget !== null && Math.abs(this.#track.scrollLeft - this.#pendingTarget) <= 2) {
      this.#clearPending();
    }
    this.#scheduleSync();
  };

  #onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    event.preventDefault();
    this.#step(event.key === "ArrowRight" ? 1 : -1);
  };

  #step(direction: -1 | 1) {
    const track = this.#track;
    const { maxScroll } = stripEdges(track.scrollLeft, track.clientWidth, track.scrollWidth);
    if (maxScroll <= 1) return;

    const trackRect = track.getBoundingClientRect();
    const stops = this.#slot
      .assignedElements()
      .map(el => {
        const rect = el.getBoundingClientRect();
        const left = rect.left - trackRect.left - this.#start + track.scrollLeft;
        return { left, right: left + rect.width };
      })
      .filter(stop => stop.right > stop.left);

    const origin = this.#pendingTarget ?? track.scrollLeft;
    const target = nextStripOffset(stops, origin, track.clientWidth - this.#start, maxScroll, direction);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      this.#clearPending();
      track.scrollTo({ left: target, behavior: "auto" });
      this.#sync();
      return;
    }
    this.#pendingTarget = target;
    if (this.#pendingTimer !== undefined) clearTimeout(this.#pendingTimer);
    this.#pendingTimer = setTimeout(this.#clearPending, 450);
    track.scrollTo({ left: target, behavior: "smooth" });
  }

  #scheduleSync = () => {
    if (this.#raf !== undefined) return;
    this.#raf = requestAnimationFrame(() => {
      this.#raf = undefined;
      this.#sync();
    });
  };

  /** The gutters to scroll through, on each side where this strip lines up with the card's content. */
  #bleed() {
    const root = document.documentElement;
    const none = { start: 0, end: 0 };
    const { overflowX, paddingLeft, paddingRight, borderLeftWidth, borderRightWidth } = getComputedStyle(this);
    if (root.dataset.speakeasyKind !== "inline" || overflowX !== "visible") return none;
    for (let el = this.parentElement; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflowX !== "visible") return none;
    }
    const gutters = getComputedStyle(root);
    const start = parseFloat(gutters.paddingLeft);
    const end = parseFloat(gutters.paddingRight);
    const box = this.getBoundingClientRect();
    const left = box.left + parseFloat(paddingLeft) + parseFloat(borderLeftWidth);
    const right = box.right - parseFloat(paddingRight) - parseFloat(borderRightWidth);
    return {
      start: Math.abs(left - start) <= 1 ? start : 0,
      end: Math.abs(root.clientWidth - end - right) <= 1 ? end : 0,
    };
  }

  #sync() {
    const track = this.#track;
    const bleed = this.#bleed();
    this.#start = bleed.start;
    this.style.setProperty("--strip-start", `${bleed.start}px`);
    this.style.setProperty("--strip-end", `${bleed.end}px`);
    const { overflows, atStart, atEnd } = stripEdges(track.scrollLeft, track.clientWidth, track.scrollWidth);
    // Items run off the pane's edge. Fade only where the strip stops short of it.
    const left = overflows && !atStart && !bleed.start;
    const right = overflows && !atEnd && !bleed.end;
    const fade = left && right ? "both" : left ? "left" : right ? "right" : "";
    if (fade) track.dataset.fade = fade;
    else delete track.dataset.fade;

    track.tabIndex = overflows ? 0 : -1;

    this.#prev.hidden = atStart;
    this.#prev.disabled = atStart;
    this.#prev.tabIndex = atStart ? -1 : 0;

    this.#next.hidden = atEnd;
    this.#next.disabled = atEnd;
    this.#next.tabIndex = atEnd ? -1 : 0;
  }
}

export function defineStrip() {
  if (!customElements.get("speakeasy-strip")) {
    customElements.define("speakeasy-strip", SpeakeasyStrip);
  }
}
