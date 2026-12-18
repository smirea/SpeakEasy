import { clamp, part, pose, pulse, ramp, rest, type Drawing, type Paint, type Pose } from "./art.ts";

const baseReach = 69;
const releaseMs = 560;
const control = "button,a[href],summary,label.picker,label.workspace";
const layer = "dialog,[popover],.popover,[aria-modal=true]";

interface Actor {
  node: Element;
  owner: Element;
  paint: Paint;
  busy: boolean;
  state: Pose;
  goal: Pose;
  rect?: { left: number; top: number; width: number; height: number };
  disabled: boolean;
  open: boolean;
  active: boolean;
}

type Point = { x: number; y: number; touch: boolean; drag?: boolean; target: Element | null };

function ownerOf(target: EventTarget | null) {
  return target instanceof Element ? target.closest(control) ?? target.closest("[data-icon]") : null;
}

function follow(from: number, to: number, amount: number) {
  const next = from + (to - from) * amount;
  return Math.abs(to - next) < .002 ? to : next;
}

function approach(distance: number, edge: number, reach: number) {
  if (distance >= reach) return 0;
  const progress = Math.min(1, (reach - distance) / (reach - edge));
  // Ease out early, leaving a quarter of the reaction for the inner half.
  return 3 * progress / (1 + 2 * progress);
}

export function zoom({ near, over, hold, click }: Pose) {
  const pop = .13 * pulse(click, 0, .22, .6) + .025 * pulse(click, .6, .72, .95);
  return 1 + .025 * near + .035 * over + .065 * hold + pop * (1 - hold);
}

export function illustration(draw: Drawing, center = 12, busy = false) {
  return (svg: SVGSVGElement) => {
    const lens = part(svg, "g");
    const paint = draw(part(lens, "g"));
    const stop = register(svg, state => {
      pose(lens, { cx: center, cy: center, sx: zoom(state) });
      paint(state);
    }, busy);
    return () => {
      stop();
      lens.remove();
    };
  };
}

// Keep release on the control so a replacement drawing (mute, copy, expand)
// picks up the same click even if Svelte swaps it before the next frame.
const releases = new WeakMap<Element, number>();
const swaps = new WeakMap<Element, Pose>();
const selections = new WeakMap<Element, number>();
let player: ReturnType<typeof createPlayer> | undefined;

export function celebrate(owner: Element) {
  if (!player) return;
  releases.set(owner, performance.now());
  player.update();
}

// The action happens immediately. Only a just-activated button or menu
// stays inert through the first part of its reply. Escape and outside taps skip it.
export function finishGesture(node: HTMLElement) {
  // Svelte can reuse the transition if the menu reopens mid-exit.
  return () => {
    const at = selections.get(node) ?? releases.get(node);
    selections.delete(node);
    if (at === undefined || performance.now() - at > 90 || matchMedia("(prefers-reduced-motion: reduce)").matches) return { duration: 0 };
    return { duration: 190, css: (_t: number, u: number) => `opacity:${1 - u ** 3}` };
  };
}

export function register(node: Element, paint: Paint, busy = false) {
  player ??= createPlayer();
  const cleanup = player.add(node, paint, busy);
  return () => {
    if (cleanup()) player = undefined;
  };
}

function createPlayer() {
  const actors = new Map<Element, Actor>();
  const visible = new Set<Actor>();
  const moving = new Set<Actor>();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const abort = new AbortController();
  const options = { passive: true, capture: true, signal: abort.signal };
  let pointer: Point | undefined;
  let held: Element | null = null;
  let tapped: Element | null = null;
  let focus: Element | null = null;
  let keyClick: Element | null = null;
  let scroll: Element | undefined;
  let viewport: Element | undefined;
  let scrollTop = 0;
  let scrollLeft = 0;
  let drift = 0;
  let touchUntil = 0;
  let lastTouch = 0;
  let scrollUntil = 0;
  let frame = 0;
  let previous = 0;
  let dirty = false;
  let layout = false;
  let retarget = false;

  function schedule() {
    if (!frame && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
  }

  function update() {
    dirty = true;
    schedule();
  }

  function invalidate() {
    layout = true;
    update();
  }

  function readControl(actor: Actor) {
    const { owner, node } = actor;
    const disabled = owner.matches(":disabled") || owner.getAttribute("aria-disabled") === "true" ||
      (owner.localName === "label" && !!owner.querySelector("input:disabled"));
    actor.disabled = disabled || !!owner.closest("[inert]");
    // Open menus keep reacting. A selected document or expanded email can
    // remain on screen indefinitely, so it holds its pose until approached.
    const signal = node.getAttribute("data-icon-active");
    actor.active = !actor.disabled && signal !== "selected" && (signal !== null ||
      owner.getAttribute("aria-expanded") === "true" ||
      (node.hasAttribute("data-icon") && owner.getAttribute("aria-pressed") === "true"));
    actor.open = actor.active || signal === "selected" || owner.getAttribute("aria-busy") === "true" ||
      (owner.localName === "summary" && !!owner.parentElement?.hasAttribute("open")) ||
      (owner.getAttribute("role") === "tab" && owner.getAttribute("aria-selected") === "true");
  }

  // A menu stays open and an empty composer stays asleep across a blur.
  // Reduced motion uses these same stills, including subsequent state changes.
  function settle(actor: Actor) {
    moving.delete(actor);
    const { state, goal } = actor;
    const open = Number(actor.open);
    const over = Number(actor.active);
    const sleep = Number(actor.disabled);
    const t = (over || actor.busy) && !reduced.matches ? state.t : 0;
    Object.assign(goal, rest, { near: over, over, open, sleep, t });
    if (state.swap || state.hold || state.x || state.y || state.click < 1 || state.near !== over || state.over !== over ||
        state.open !== open || state.sleep !== sleep || state.t !== t) {
      Object.assign(state, goal);
      actor.paint(state);
    }
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const actor = actors.get(entry.target);
      if (!actor) continue;
      if (entry.isIntersecting) {
        const { left, top, width, height } = entry.boundingClientRect;
        actor.rect = { left, top, width, height };
        readControl(actor);
        if (reduced.matches) settle(actor);
        visible.add(actor);
      } else {
        visible.delete(actor);
        settle(actor);
      }
    }
    update();
  });

  // Only remeasure after layout changes. Pointer movement, looping and settling
  // normally need no geometry reads, even in a conversation with many rows.
  function sample(now: number) {
    dirty = false;
    // Disabling a focused button can remove focus without a focusout.
    if (focus && !focus.contains(document.activeElement)) {
      releaseKey();
      focus = null;
    }
    const p = pointer;
    const touching = !!p?.touch && now < touchUntil;
    const region = p?.touch && scroll && now < scrollUntil ? scroll.getBoundingClientRect() : null;
    if (p && !p.drag && (layout || retarget) && (!p.touch || touching)) p.target = document.elementFromPoint(p.x, p.y);
    const hit = p && (!p.touch || touching) ? p.target : null;
    const surface = hit?.closest(layer);
    const hovered = p?.touch ? null : ownerOf(hit);

    for (const actor of visible) {
      const { owner, node, goal } = actor;
      if (layout) actor.rect = undefined;
      const { disabled, active } = actor;
      const over = active || (!disabled && (owner === hovered || owner === focus || owner === held || (touching && owner === tapped)));
      goal.over = Number(over);
      goal.open = Number(actor.open);
      goal.sleep = Number(disabled);
      goal.hold = Number(!disabled && owner === held);
      goal.near = Math.max(goal.over, goal.hold);
      goal.x = goal.y = 0;

      const passing = region && scroll?.contains(node);
      // The drop overlay is transparent to hit testing. Only its clip
      // should follow the file, never the buttons behind it.
      const catching = p?.drag && active && node.closest(".drop");
      if (p && !disabled && (hit || passing || catching) && (active || !surface || surface.contains(node))) {
        const rect = actor.rect ??= node.getBoundingClientRect();
        const dx = p.x - (rect.left + rect.width / 2);
        const dy = p.y - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy);
        // The radius includes the full icon size. Reach full strength at its edge.
        const size = Math.max(rect.width, rect.height);
        const reach = baseReach + size;
        let near = hit ? approach(distance, size / 2, reach) : 0;
        if (!over && (hovered || touching)) near *= touching ? .6 : .42;
        if (passing) {
          // A finger lifts when kinetic scrolling starts. Let passing icons
          // glance up along a narrow band through that same reading position.
          const line = region.top + region.height * (.4 + .22 * clamp((p.y - region.top) / region.height));
          const side = ramp(Math.abs(dx), 0, Math.max(reach, .6 * region.width));
          const offset = line - rect.top - rect.height / 2 + 12 * side * drift;
          near = (.8 - .44 * side) * approach(Math.abs(offset), 0, reach);
          goal.x = .55 * near * Math.tanh(dx / reach);
          goal.y = near * (.78 * Math.tanh(offset / 15) + .22 * drift);
        } else if (near || over) {
          const direction = Math.max(10, distance);
          // An open picker watches its menu. Speech and retry indicators
          // only follow movement inside the standard proximity field.
          const attention = active && !catching && owner !== hovered && !owner.hasAttribute("aria-expanded") ? near : Math.max(goal.near, near);
          goal.x = dx / direction * attention;
          goal.y = dy / direction * attention;
        }
        goal.near = Math.max(goal.near, near);
      }
      if (goal.near || goal.open !== actor.state.open || goal.sleep !== actor.state.sleep || actor.state.near || actor.state.swap || actor.busy ||
          now - (releases.get(owner) ?? -Infinity) < releaseMs) {
        moving.add(actor);
      }
    }
    layout = retarget = false;
  }

  function tick(now: number) {
    frame = 0;
    const dt = Math.min(40, previous ? now - previous : 16);
    previous = now;
    if (pointer?.touch && touchUntil && now >= touchUntil) {
      touchUntil = 0;
      tapped = pointer.target = null;
      dirty = true;
    }
    if (scroll && now >= scrollUntil) {
      scroll = undefined;
      dirty = true;
    }
    if (dirty) sample(now);
    const gaze = 1 - Math.exp(-dt / 34);
    const blend = 1 - Math.exp(-dt / 52);
    const pressure = 1 - Math.exp(-dt / 26);
    const swap = 1 - Math.exp(-dt / 82);
    for (const actor of moving) {
      const { state, goal, owner } = actor;
      state.near = follow(state.near, goal.near, gaze);
      state.x = follow(state.x, goal.x, gaze);
      state.y = follow(state.y, goal.y, gaze);
      state.over = follow(state.over, goal.over, blend);
      state.open = follow(state.open, goal.open, blend);
      state.swap = follow(state.swap, 0, swap);
      state.sleep = follow(state.sleep, goal.sleep, blend);
      const click = clamp((now - (releases.get(owner) ?? -Infinity)) / releaseMs);
      // For a second tap inside a release, keep the previous gesture moving
      // while the new squeeze covers it. Even a sub-frame tap gets a windup.
      const repeat = click < .085 && click < state.click && state.click < 1 && state.hold < .8;
      state.click = repeat ? Math.min(1, state.click + dt / releaseMs) : click;
      state.hold = Math.max(follow(state.hold, repeat ? 1 : goal.hold, pressure), .56 * pulse(click, 0, .04, .12));
      // On exit, blend out the current pose without starting the next beat.
      // A quick re-entry resumes that same phase once the drawing is engaged.
      if (actor.busy || (goal.over && (state.t < .15 || state.over >= .45))) state.t += dt / 1000;
      else if (!state.over) state.t = 0;
      actor.paint(state);
      if (!actor.busy && !state.swap && !state.over && state.open === goal.open && state.sleep === goal.sleep && state.click === 1 && state.hold === goal.hold &&
          state.near === goal.near && state.x === goal.x && state.y === goal.y) moving.delete(actor);
    }
    if (moving.size || scroll || (touchUntil && touchUntil !== Infinity)) schedule();
    if (!frame) previous = 0;
  }

  function aim(e: PointerEvent) {
    if (!e.isPrimary || reduced.matches) return;
    const touch = e.pointerType === "touch";
    if (touch && e.type !== "pointerdown" && touchUntil !== Infinity) return;
    pointer = { x: e.clientX, y: e.clientY, touch, target: e.target instanceof Element ? e.target : null };
    if (e.type === "pointerdown") {
      focus = null;
      held = e.button === 0 ? ownerOf(e.target) : null;
      tapped = touch ? held : null;
      scroll = undefined;
    }
    touchUntil = touch ? Infinity : 0;
    update();
  }

  function release(e: PointerEvent) {
    if (!e.isPrimary) return;
    held = null;
    if (e.type === "pointercancel" && !pointer?.touch) pointer = undefined;
    if (pointer?.touch) {
      lastTouch = performance.now();
      touchUntil = e.type === "pointercancel" ? 0 : lastTouch + 230;
      if (!touchUntil) tapped = pointer.target = null;
    }
    update();
  }

  function clear(event: Event) {
    pointer = scroll = viewport = undefined;
    touchUntil = 0;
    focus = held = tapped = keyClick = null;
    cancelAnimationFrame(frame);
    frame = previous = 0;
    // A native file picker takes focus on the click that opens it. Finish
    // the shutter or clip snap if the page is still visible behind it.
    const cutoff = event.type === "blur" && !document.hidden ? performance.now() - releaseMs : Infinity;
    for (const actor of visible) {
      if ((releases.get(actor.owner) ?? -Infinity) > cutoff) continue;
      releases.delete(actor.owner);
      readControl(actor);
      settle(actor);
    }
    invalidate();
  }

  document.addEventListener("pointermove", aim, options);
  document.addEventListener("pointerover", aim, options);
  document.addEventListener("pointerdown", aim, options);
  document.addEventListener("pointerup", release, options);
  document.addEventListener("pointercancel", release, options);
  document.addEventListener("contextmenu", () => {
    // A native menu can consume the matching pointerup (including Ctrl-click).
    held = tapped = null;
    touchUntil = 0;
    if (pointer?.touch) pointer = undefined;
    update();
  }, options);
  document.addEventListener("pointerout", e => {
    if (!e.relatedTarget && e.pointerType !== "touch") {
      pointer = undefined;
      held = null;
      update();
    }
  }, options);
  document.addEventListener("dragover", e => {
    if (reduced.matches || !e.dataTransfer?.types.includes("Files")) return;
    pointer = { x: e.clientX, y: e.clientY, touch: false, drag: true, target: null };
    update();
  }, options);
  function endDrag(e: DragEvent) {
    if (pointer?.drag && (e.type === "drop" || !e.relatedTarget)) {
      pointer = undefined;
      update();
    }
  }
  document.addEventListener("dragleave", endDrag, options);
  document.addEventListener("drop", endDrag, options);
  document.addEventListener("click", e => {
    const owner = ownerOf(e.target);
    if (!owner || reduced.matches) return;
    // Enter dispatches click on keydown. Space activates on keyup.
    const menu = owner.closest(".popover");
    if (menu) selections.set(menu, performance.now());
    if (!e.detail && owner === held && owner === focus && !menu) keyClick = owner;
    else celebrate(owner);
  }, options);
  document.addEventListener("focusin", e => {
    focus = e.target instanceof Element && e.target.matches(":focus-visible") ? e.target.closest(control) : null;
    update();
  }, options);
  function releaseKey() {
    if (keyClick) celebrate(keyClick);
    keyClick = null;
    if (held === focus) held = null;
  }
  document.addEventListener("focusout", () => {
    releaseKey();
    focus = null;
    update();
  }, options);
  document.addEventListener("keydown", e => {
    if (pointer && (focus || e.key === "Tab" || (e.target instanceof Element && e.target.closest("input,textarea,[contenteditable]")))) {
      pointer = undefined;
      update();
    }
    if (!e.repeat && focus && (e.key === " " || e.key === "Enter")) {
      held = focus;
      update();
    }
  }, options);
  document.addEventListener("keyup", e => {
    if (e.key === " " || e.key === "Enter") {
      releaseKey();
      update();
    }
  }, options);
  document.addEventListener("scroll", e => {
    const target = e.target;
    if (!(target instanceof Element)) {
      viewport = undefined;
      invalidate();
      return;
    }
    const now = performance.now();
    const top = target.scrollTop;
    const left = target.scrollLeft || 0;
    const dy = top - scrollTop;
    if (pointer?.touch && (touchUntil === Infinity || now - lastTouch < 1000 || now < scrollUntil)) {
      drift = scroll === target ? .6 * drift + .4 * Math.tanh(dy / 9) : 0;
      scroll = target;
      scrollUntil = now + 115;
    }
    // Measure once at the start of a scroll. Between layout changes the
    // drawings move by the scroller's delta, including horizontal tab strips.
    if (viewport !== target) layout = true;
    if (!layout) {
      for (const actor of visible) {
        if (!actor.rect || !target.contains(actor.node)) continue;
        actor.rect.top -= dy;
        actor.rect.left -= left - scrollLeft;
      }
    }
    viewport = target;
    scrollTop = top;
    scrollLeft = left;
    retarget = true;
    update();
  }, options);
  window.addEventListener("resize", invalidate, options);
  window.visualViewport?.addEventListener("resize", invalidate, options);
  document.addEventListener("load", invalidate, options);
  function transitioned(e: TransitionEvent) {
    if (!/color|opacity|shadow|filter/.test(e.propertyName)) invalidate();
  }
  document.addEventListener("transitionend", transitioned, options);
  document.addEventListener("transitioncancel", transitioned, options);
  document.addEventListener("animationend", invalidate, options);
  window.addEventListener("blur", clear, { signal: abort.signal });
  document.addEventListener("visibilitychange", clear, options);
  reduced.addEventListener("change", clear, { signal: abort.signal });

  const switches = new MutationObserver(records => {
    // A channel can disappear under a stationary pointer. Don't retain
    // its whole conversation until the next scroll or pointer movement.
    if (viewport && !viewport.isConnected) viewport = undefined;
    if (pointer?.target && !pointer.target.isConnected) {
      pointer.target = null;
      invalidate();
    }
    if (focus && !focus.isConnected) {
      releaseKey();
      focus = null;
    }
    // Typing and streaming messages can move controls. Defer measuring them
    // until the next input instead of starting a frame for every text change.
    let changed: Set<Element> | undefined;
    let all = false;
    for (const { type, target, attributeName } of records) {
      // The Pages separator exposes its width on every drag, double-click
      // and arrow key. Track that instead of observing all inline styles.
      if (type !== "attributes" || attributeName === "aria-valuenow") {
        layout = true;
        continue;
      }
      if (!(target instanceof Element) || attributeName === "inert" || attributeName === "open" || target.localName === "fieldset") {
        layout = all = true;
        break;
      }
      changed ??= new Set();
      changed.add(target.localName === "input" ? ownerOf(target) ?? target : target);
    }
    if (!all && !changed) return;
    for (const actor of visible) {
      if (!all && !changed?.has(actor.owner) && !changed?.has(actor.node)) continue;
      readControl(actor);
      if (reduced.matches) settle(actor);
    }
    update();
  });
  switches.observe(document, {
    subtree: true, childList: true, characterData: true,
    attributeFilter: ["aria-expanded", "aria-pressed", "aria-selected", "aria-busy", "aria-disabled", "aria-valuenow", "disabled", "inert", "open", "data-icon-active"],
  });

  function add(node: Element, paint: Paint, busy: boolean) {
    const owner = node.closest(control) ?? node;
    const state = { ...rest };
    const actor: Actor = { node, owner, paint, busy, state, goal: { ...state }, disabled: false, open: false, active: false };
    readControl(actor);
    state.sleep = Number(actor.disabled);
    state.near = state.over = Number(actor.active);
    state.open = Number(actor.open);
    const handoff = swaps.get(owner);
    if (handoff && !reduced.matches) {
      const click = clamp((performance.now() - (releases.get(owner) ?? -Infinity)) / releaseMs);
      Object.assign(state, handoff, { click, swap: 1 - handoff.swap });
      swaps.delete(owner);
    }
    paint(state);
    actors.set(node, actor);
    observer.observe(node);
    return () => {
      // Carry a continuous gaze through both halves of a swap, including
      // Check reverting to Copy long after the release has played.
      if (owner !== node && (state.near || state.open || state.swap || state.click < 1 || owner.hasAttribute("aria-expanded") || owner.hasAttribute("aria-busy"))) {
        swaps.set(owner, state);
        queueMicrotask(() => swaps.delete(owner));
      }
      observer.unobserve(node);
      visible.delete(actor);
      moving.delete(actor);
      actors.delete(node);
      if (actors.size) return false;
      observer.disconnect();
      switches.disconnect();
      abort.abort();
      cancelAnimationFrame(frame);
      return true;
    };
  }
  return { add, update };
}
