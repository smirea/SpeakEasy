import { clamp, pulse, ramp, rest, type Paint, type Pose } from "./art.ts";

const reach = 50;
const releaseMs = 560;
const control = "button,a[href],summary,label.picker,label.workspace";
const layer = "dialog,[popover],[aria-modal=true]";

interface Actor {
  node: Element;
  owner: Element;
  paint: Paint;
  busy: boolean;
  state: Pose;
  goal: Pose;
}

type Point = { x: number; y: number; touch: boolean };

function follow(from: number, to: number, amount: number) {
  const next = from + (to - from) * amount;
  return Math.abs(to - next) < .002 ? to : next;
}

export function zoom({ near, over, hold, click }: Pose) {
  return 1 + .025 * near + .035 * over + .10 * hold + .13 * pulse(click, 0, .22, .6) + .025 * pulse(click, .6, .72, .95);
}

// Keep release on the control so a replacement drawing (mute, copy, expand)
// picks up the same click even if Svelte swaps it before the next frame.
const releases = new WeakMap<Element, number>();
let player: ReturnType<typeof createPlayer> | undefined;

export function celebrate(owner: Element) {
  if (!player) return;
  releases.set(owner, performance.now());
  player.update();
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
  let scroll: Element | undefined;
  let touchUntil = 0;
  let scrollUntil = 0;
  let frame = 0;
  let previous = 0;
  let dirty = false;

  function schedule() {
    if (!frame && !document.hidden && !reduced.matches) frame = requestAnimationFrame(tick);
  }

  function update() {
    dirty = true;
    schedule();
  }

  function reset(actor: Actor) {
    if (!moving.delete(actor) && !actor.state.near && actor.state.click === 1) return;
    Object.assign(actor.state, rest);
    Object.assign(actor.goal, rest);
    actor.paint(rest);
  }

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const actor = actors.get(entry.target);
      if (!actor) continue;
      if (entry.isIntersecting) visible.add(actor);
      else {
        visible.delete(actor);
        reset(actor);
      }
    }
    update();
  });

  // Batch geometry reads ahead of writes. Looping and settling require no layout
  // reads, and a long chat only contributes icons currently in the viewport.
  function sample(now: number) {
    dirty = false;
    const p = pointer;
    const touching = p?.touch && now < touchUntil;
    const scrolling = p?.touch && scroll && now < scrollUntil;
    const region = scrolling ? scroll!.getBoundingClientRect() : undefined;
    const hit = p && (!p.touch || touching) ? document.elementFromPoint(p.x, p.y) : null;
    const surface = hit?.closest(layer);
    const hovered = p?.touch ? null : hit?.closest(control);

    for (const actor of visible) {
      const { owner, node, goal } = actor;
      const disabled = owner.matches(":disabled,[aria-disabled=true],label:has(input:disabled)") || !!owner.closest("[inert]");
      const open = owner.matches('[aria-expanded=true],[aria-pressed=true],[role=tab][aria-selected=true],summary:is(details[open] > *)');
      const over = !disabled && (owner === hovered || owner === focus || owner === held || (touching && owner === tapped) || open || (owner === node && !p?.touch && !!hit && node.contains(hit)));
      goal.over = Number(over);
      goal.open = Number(!disabled && open);
      goal.sleep = Number(disabled);
      goal.hold = Number(!disabled && owner === held);
      goal.near = Math.max(goal.over, goal.hold);
      goal.x = goal.y = 0;

      if (p && !disabled && (hit || region) && (open || !surface || surface.contains(node))) {
        const rect = node.getBoundingClientRect();
        const dx = p.x - (rect.left + rect.width / 2);
        const dy = p.y - (rect.top + rect.height / 2);
        const distance = Math.hypot(dx, dy);
        const edge = Math.max(0, distance - rect.width / 2);
        let near = hit ? 1 - ramp(edge, 0, reach) : 0;
        if (!over && (hovered || touching)) near *= touching ? .6 : .42;
        if (region && scroll!.contains(node)) {
          // A finger lifts when kinetic scrolling starts. Let passing icons
          // glance up along a narrow band through that same reading position.
          const line = region.top + region.height * (.4 + .22 * clamp((p.y - region.top) / region.height));
          const offset = line - rect.top - rect.height / 2;
          near = .78 * (1 - ramp(Math.abs(offset), 0, reach));
          goal.x = .5 * near * Math.sign(dx);
          goal.y = near * Math.tanh(offset / 15);
        } else {
          const direction = Math.max(10, distance);
          goal.x = dx / direction * Math.max(goal.near, near);
          goal.y = dy / direction * Math.max(goal.near, near);
        }
        goal.near = Math.max(goal.near, near);
      }
      if (goal.near || goal.sleep !== actor.state.sleep || moving.has(actor) || actor.state.near || actor.busy || now - (releases.get(owner) ?? -Infinity) < releaseMs) {
        moving.add(actor);
      }
    }
  }

  function tick(now: number) {
    frame = 0;
    const dt = Math.min(40, previous ? now - previous : 16);
    previous = now;
    if (pointer?.touch && touchUntil && now >= touchUntil) {
      touchUntil = 0;
      dirty = true;
    }
    if (scroll && now >= scrollUntil) {
      scroll = undefined;
      dirty = true;
    }
    if (dirty) sample(now);
    const aim = 1 - Math.exp(-dt / 34);
    const blend = 1 - Math.exp(-dt / 52);
    const pressure = 1 - Math.exp(-dt / 26);
    for (const actor of moving) {
      const { state, goal, owner } = actor;
      state.near = follow(state.near, goal.near, aim);
      state.x = follow(state.x, goal.x, aim);
      state.y = follow(state.y, goal.y, aim);
      state.over = follow(state.over, goal.over, blend);
      state.open = follow(state.open, goal.open, blend);
      state.sleep = follow(state.sleep, goal.sleep, blend);
      state.click = clamp((now - (releases.get(owner) ?? -Infinity)) / releaseMs);
      // Even a tap shorter than one frame has a short anticipation pose.
      state.hold = follow(state.hold, Math.max(goal.hold, .65 * pulse(state.click, 0, .045, .15)), pressure);
      state.t = state.over || actor.busy ? state.t + dt / 1000 : 0;
      actor.paint(state);
      if (!actor.busy && !state.over && !state.open && state.sleep === goal.sleep && state.click === 1 && state.hold === goal.hold &&
          state.near === goal.near && state.x === goal.x && state.y === goal.y) moving.delete(actor);
    }
    if (moving.size || scroll || (touchUntil && touchUntil !== Infinity)) schedule();
    if (!frame) previous = 0;
  }

  function aim(e: PointerEvent) {
    if (!e.isPrimary || reduced.matches) return;
    const touch = e.pointerType === "touch";
    if (touch && e.type !== "pointerdown" && touchUntil !== Infinity) return;
    pointer = { x: e.clientX, y: e.clientY, touch };
    if (e.type === "pointerdown") {
      focus = null;
      held = e.button === 0 && e.target instanceof Element ? e.target.closest(control) : null;
      tapped = touch ? held : null;
      scroll = undefined;
    }
    touchUntil = touch ? Infinity : 0;
    update();
  }

  function release(e: PointerEvent) {
    if (!e.isPrimary) return;
    held = null;
    if (pointer?.touch) touchUntil = e.type === "pointercancel" ? 0 : performance.now() + 230;
    update();
  }

  function clear() {
    pointer = scroll = undefined;
    touchUntil = 0;
    focus = held = tapped = null;
    cancelAnimationFrame(frame);
    frame = previous = 0;
    for (const actor of visible) reset(actor);
    update();
  }

  document.addEventListener("pointermove", aim, options);
  document.addEventListener("pointerover", aim, options);
  document.addEventListener("pointerdown", aim, options);
  document.addEventListener("pointerup", release, options);
  document.addEventListener("pointercancel", release, options);
  document.addEventListener("pointerout", e => {
    if (!e.relatedTarget && e.pointerType !== "touch") {
      pointer = undefined;
      update();
    }
  }, options);
  document.addEventListener("click", e => {
    const owner = e.target instanceof Element && e.target.closest(control);
    if (owner && !reduced.matches) celebrate(owner);
  }, options);
  document.addEventListener("focusin", e => {
    focus = e.target instanceof Element && e.target.matches(":focus-visible") ? e.target.closest(control) : null;
    update();
  }, options);
  document.addEventListener("focusout", () => {
    if (held === focus) held = null;
    focus = null;
    update();
  }, options);
  document.addEventListener("keydown", e => {
    if (focus && (e.key === " " || e.key === "Enter")) {
      held = focus;
      update();
    }
  }, options);
  document.addEventListener("keyup", e => {
    if (e.key === " " || e.key === "Enter") {
      held = null;
      update();
    }
  }, options);
  document.addEventListener("scroll", e => {
    if (pointer?.touch && e.target instanceof Element) {
      scroll = e.target;
      scrollUntil = performance.now() + 115;
    }
    update();
  }, options);
  window.addEventListener("resize", update, options);
  window.addEventListener("blur", clear, { signal: abort.signal });
  document.addEventListener("visibilitychange", clear, options);
  reduced.addEventListener("change", clear, { signal: abort.signal });

  const switches = new MutationObserver(update);
  switches.observe(document, {
    subtree: true, attributes: true,
    attributeFilter: ["aria-expanded", "aria-pressed", "aria-selected", "disabled", "inert", "open"],
  });

  function add(node: Element, paint: Paint, busy: boolean) {
    const owner = node.closest(control) ?? node;
    const state = { ...rest, sleep: Number(owner.matches(":disabled")) };
    paint(state);
    actors.set(node, { node, owner, paint, busy, state, goal: { ...state } });
    observer.observe(node);
    return () => {
      const actor = actors.get(node)!;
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
