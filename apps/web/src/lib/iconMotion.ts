// Lucide's canonical SVG class and child order come from the installed icon data.
// Work on those shapes in place so the control keeps its hit area and accessible name.
const control = "button, a[href], summary, label.picker, label.workspace";
const artwork = "svg.lucide, [data-motion], [data-emoji]";

type Motion = (icon: Element, pressed: boolean) => void;
type Timing = { duration?: number; delay?: number; origin?: string; repeatAfter?: number; end?: string };

function move(
  shape: Element,
  poses: string[],
  { duration = 220, delay = 0, origin = "center", repeatAfter = 0, end = "none" }: Timing = {},
) {
  if (!shape) return;
  if (repeatAfter && !(shape.closest(control) ?? shape).matches(":hover")) repeatAfter = 0;
  const sequence = ["none", ...poses, end];
  const cycle = duration + repeatAfter;
  const frames = sequence.map((transform, i) => ({
    transform,
    transformOrigin: origin,
    offset: (i / (sequence.length - 1)) * (duration / cycle),
    easing: i === 0 ? "ease-out" : "ease-in-out",
  }));
  // Leave a quiet interval between gestures, including the stagger between parts.
  if (repeatAfter) frames.push({ ...frames[0], offset: 1 });
  shape.animate(frames, {
    id: repeatAfter ? "icon-loop" : "icon-motion",
    duration: cycle,
    delay,
    iterations: repeatAfter ? Infinity : 1,
  });
}

function trace(path: Element, delay = 0, backwards = false) {
  if (!(path instanceof SVGGeometryElement)) return;
  const length = path.getTotalLength();
  path.animate(
    { strokeDasharray: [length, length], strokeDashoffset: [backwards ? -length : length, 0] },
    { id: "icon-motion", duration: 210, delay, easing: "ease-out", fill: "backwards" },
  );
}

function launch(icon: Element, x: number, y: number) {
  const travel = (distance: number) => `translate(${x * distance}%,${y * distance}%)`;
  icon.animate([
    { transform: "none", opacity: 1 },
    { transform: travel(-9), opacity: 1, offset: .18 },
    { transform: travel(56), opacity: 0, offset: .49 },
    { transform: travel(-48), opacity: 0, offset: .5 },
    { transform: travel(6), opacity: 1, offset: .82 },
    { transform: "none", opacity: 1 },
  ], { id: "icon-motion", duration: 285 });
}

function arrow(x: number, y: number): Motion {
  return (icon, pressed) => {
    if (pressed) launch(icon, x, y);
    else move(icon, [`translate(${x * 16}%,${y * 16}%)`, `translate(${-x * 3}%,${-y * 3}%)`]);
  };
}

function corners(direction: number): Motion {
  return ({ children }, pressed) => {
    for (const [i, part] of Array.from(children).entries()) {
      const d = (i < 2 ? 1 : -1) * direction;
      move(part, pressed
        ? [`translate(${-2 * d}px,${2 * d}px)`, `translate(${2 * d}px,${-2 * d}px)`]
        : [`translate(${1.8 * d}px,${-1.8 * d}px)`]);
    }
  };
}

function panel(direction: number): Motion {
  return ({ children: [, divider, chevron] }, pressed) => {
    move(chevron, [`translateX(${direction * (pressed ? 4 : 2)}px)`]);
    move(divider, [`translateX(${direction * (pressed ? 5 : 1.5)}px)`], { delay: 35 });
  };
}

function transfer(direction: number): Motion {
  return (icon, pressed) => {
    const [shaft, second, third] = icon.children;
    const [tip, tray] = direction > 0 ? [third, second] : [second, third];
    for (const part of [shaft, tip]) {
      move(part, pressed
        ? [`translateY(${-2 * direction}px)`, `translateY(${5 * direction}px)`]
        : [`translateY(${3 * direction}px)`]);
    }
    move(tray, [pressed ? "scale(1.14,.72)" : "scaleX(1.12)"], { delay: pressed ? 95 : 35 });
  };
}

function grin(eye: Element, mouth: Element, otherEye: Element, pressed: boolean) {
  move(eye, ["scale(1.4,.1)"], { duration: 155 });
  if (pressed) move(otherEye, ["scale(1.4,.1)"], { duration: 155 });
  move(mouth, [pressed ? "translateY(-1px) scale(1.3,1.8)" : "scale(1.22,1.35)"], { delay: 30 });
}

function twinkle(parts: Element[], pressed: boolean) {
  for (const part of parts) {
    move(part, pressed ? ["scale(.55) rotate(45deg)", "scale(1.35) rotate(100deg)"]
      : ["rotate(-16deg) scale(1.24)", "rotate(7deg)"], pressed ? { end: "rotate(90deg)" } : {});
  }
}

// The busy spinner and incoming state changes animate on mount in layout.css.
const motions: Record<string, Motion> = {
  "arrow-up": arrow(0, -1),
  "arrow-down": arrow(0, 1),
  "arrow-right": arrow(1, 0),
  "arrow-left": arrow(-1, 0),
  "arrow-left-right": ({ children }, pressed) => {
    Array.from(children).forEach((part, i) => {
      const d = i < 2 ? -1 : 1;
      move(part, pressed ? [`translateX(${-4 * d}px)`, `translateX(${3 * d}px)`] : [`translateX(${2 * d}px)`],
        { delay: i < 2 ? 0 : 45 });
    });
  },
  "chevron-down": (icon, pressed) => move(icon, pressed
    ? ["scale(1.25,.64)", "translateY(18%) scaleY(1.2)"] : ["translateY(14%)"]),
  "chevron-right": (icon, pressed) => move(icon, pressed
    ? ["scaleX(.6)", "translateX(22%) scaleX(1.2)"] : ["translateX(12%)", "translateX(-4%)"]),
  "chevrons-up-down": ({ children: [down, up] }, pressed) => {
    move(down, pressed ? ["translateY(-3px)", "translateY(2px)"] : ["translateY(2px)"]);
    move(up, pressed ? ["translateY(3px)", "translateY(-2px)"] : ["translateY(-2px)"]);
  },
  "panel-right-open": panel(-1),
  "panel-right-close": panel(1),
  "maximize-2": corners(1),
  "minimize-2": corners(-1),
  menu: ({ children: [top, middle, bottom] }, pressed) => {
    move(top, [pressed ? "translateY(7px) rotate(45deg)" : "translateX(3px)"]);
    move(middle, [pressed ? "scaleX(.12)" : "translateX(-3px)"]);
    move(bottom, [pressed ? "translateY(-7px) rotate(-45deg)" : "translateX(3px)"]);
  },
  "log-out": ({ children: [tip, shaft, door] }, pressed) => {
    for (const part of [tip, shaft]) move(part, pressed
      ? ["translateX(-4px)", "translateX(6px)"] : ["translateX(2px)"]);
    move(door, [pressed ? "scaleX(.45)" : "scaleX(.8)"], { origin: "left" });
  },
  "external-link": ({ children: [tip, shaft, box] }, pressed) => {
    for (const part of [tip, shaft]) move(part, pressed
      ? ["translate(-3px,3px)", "translate(4px,-4px)"] : ["translate(2px,-2px)"]);
    move(box, [pressed ? "scale(.82)" : "translate(-1px,1px)"]);
  },
  hash: ({ children }, pressed) => {
    Array.from(children).forEach((bar, i) => {
      const axis = i < 2 ? "X" : "Y";
      const sign = i % 2 ? -1 : 1;
      move(bar, pressed ? [`scale${axis}(.5)`, `scale${axis}(1.16)`] : [`translate${axis}(${sign * 3}px)`],
        { delay: i * 22, duration: 190 });
    });
  },
  settings: (icon, pressed) => {
    const [gear, hub] = icon.children;
    move(gear, pressed ? ["rotate(-12deg)", "rotate(130deg)"] : ["rotate(34deg)", "rotate(-5deg)"],
      pressed ? { duration: 300, end: "rotate(120deg)" } : { duration: 265 });
    move(hub, [pressed ? "scale(.45)" : "scale(1.3)"]);
  },
  bell: (icon, pressed) => {
    move(icon, pressed ? ["rotate(-24deg)", "rotate(20deg)", "rotate(-12deg)", "rotate(6deg)"]
      : ["rotate(15deg)", "rotate(-10deg)", "rotate(4deg)"], { origin: "50% 14%", duration: pressed ? 425 : 320 });
    move(icon.children[0], ["translateX(3px)", "translateX(-2px)"], { delay: 45 });
  },
  "bell-off": (icon, pressed) => {
    if (pressed) trace(icon.children[2]);
    else move(icon.children[2], ["scale(.7)", "scale(1.06)"]);
    move(icon, pressed ? ["scale(.84)", "scale(1.08)"] : ["rotate(-7deg)", "rotate(5deg)"]);
  },
  "face-slightly-smiling": (icon, pressed) => {
    const [eye, mouth, otherEye] = icon.children;
    grin(eye, mouth, otherEye, pressed);
    move(icon, pressed ? ["scale(1.1,.8)", "translateY(-12%) scale(.96,1.1)"] : ["rotate(-10deg)"]);
  },
  "face-slightly-smiling-plus": ({ children: [, eye, horizontal, mouth, vertical, otherEye] }, pressed) => {
    grin(eye, mouth, otherEye, pressed);
    twinkle([horizontal, vertical], pressed);
  },
  ellipsis: ({ children: [middle, right, left] }, pressed) => {
    [left, middle, right].forEach((dot, i) => move(dot,
      pressed ? ["scale(1.8)", "scale(.6)"] : ["translateY(-4px)", "translateY(1px)"],
      { delay: i * (pressed ? 35 : 70), duration: 245, repeatAfter: pressed ? 0 : 1190 }));
  },
  reply: (icon, pressed) => {
    const [tail, tip] = icon.children;
    if (pressed) {
      trace(tail);
      move(tip, ["translateX(4px)", "translateX(-2px)"], { delay: 75 });
    } else {
      move(icon, ["translateX(-10%) rotate(-9deg)", "rotate(3deg)"], { origin: "85% 75%" });
    }
  },
  pencil: (icon, pressed) => move(icon, pressed
    ? ["translate(-10%,4%) rotate(-12deg)", "translate(0,-9%)", "translate(12%,4%) rotate(8deg)"]
    : ["rotate(-14deg)", "rotate(5deg)"], { origin: "12% 86%" }),
  paperclip: (icon, pressed) => {
    if (pressed) trace(icon.children[0]);
    move(icon, pressed ? ["rotate(18deg) scale(.82)", "rotate(-8deg)"]
      : ["rotate(-18deg)", "rotate(11deg)", "rotate(-5deg)"], { origin: "65% 27%", duration: 310 });
  },
  copy: ({ children: [front, back] }, pressed) => {
    move(front, pressed ? ["translate(-5px,-5px)", "translate(1px,1px)"] : ["translate(1.5px,1.5px) rotate(8deg)"]);
    move(back, [pressed ? "scale(.75)" : "translate(-1px,-1px) rotate(-7deg)"]);
  },
  trash: ({ children: [a, b, bin, lid, handle] }, pressed) => {
    for (const part of [lid, handle]) move(part, pressed
      ? ["translateY(-4px)", "translateY(2px)"] : ["translateY(-2px) rotate(-12deg)", "rotate(4deg)"]);
    for (const part of [a, b, bin]) move(part, [pressed ? "translateY(2px) scaleY(.76)" : "translateY(1px)"], { delay: 55 });
  },
  download: transfer(1),
  share: transfer(-1),
  mail: (icon, pressed) => {
    move(icon.children[0], [pressed ? "scaleY(-.8)" : "scaleY(.32)"], { origin: "top" });
    move(icon, pressed ? ["translateY(12%)", "translateY(-7%)"] : ["rotate(-5deg)"]);
  },
  file: (icon, pressed) => {
    move(icon.children[1], [pressed ? "scale(.25)" : "scale(1.4)"], { origin: "bottom left" });
    move(icon, pressed ? ["skewY(12deg) scaleX(.75)", "skewY(-4deg)"] : ["rotate(-9deg)"]);
  },
  "file-text": ({ children: [, fold, ...lines] }, pressed) => {
    move(fold, [pressed ? "scale(.4)" : "scale(1.25)"]);
    lines.forEach((line, i) => pressed ? trace(line, i * 40, true)
      : move(line, ["scaleX(.5)"], { origin: "left", delay: i * 40, duration: 175 }));
  },
  "code-xml": ({ children: [right, left, slash] }, pressed) => {
    move(right, [pressed ? "translateX(-4px)" : "translateX(1.7px)"]);
    move(left, [pressed ? "translateX(4px)" : "translateX(-1.7px)"]);
    move(slash, pressed ? ["rotate(75deg) scale(.4)"] : ["rotate(-20deg)"]);
  },
  "rotate-ccw-clock": ({ children: [rim, tip, hands] }, pressed) => {
    move(hands, [pressed ? "rotate(-145deg)" : "rotate(-55deg)"], { origin: "0 70%" });
    for (const part of [rim, tip]) move(part, [pressed ? "translateY(2px)" : "translateY(-1px)"]);
  },
  "clock-3": ({ children: [, hands] }, pressed) =>
    move(hands, [pressed ? "rotate(120deg)" : "rotate(36deg)"], { origin: "bottom left" }),
  "refresh-cw": (icon, pressed) => move(icon, pressed
    ? ["rotate(-15deg)", "rotate(190deg)"] : ["rotate(50deg)", "rotate(-6deg)"],
    pressed ? { duration: 325, end: "rotate(180deg)" } : { duration: 265 }),
  headphones: (icon, pressed) => move(icon, pressed
    ? ["scale(.82,1.14)", "scale(1.15,.85)"]
    : ["rotate(-11deg) translateY(-7%)", "scale(1.07,.92)", "rotate(11deg) translateY(-7%)"],
    { duration: pressed ? 230 : 455, repeatAfter: pressed ? 0 : 1630, origin: "50% 85%" }),
  mic: ({ children: [, cradle, capsule] }, pressed) => {
    move(capsule, pressed ? ["translateY(4px) scaleY(.65)", "translateY(-2px)"] : ["translateY(-2px)", "translateY(1px)"]);
    move(cradle, [pressed ? "scaleX(.7)" : "scaleX(1.25)"], { delay: 55 });
  },
  "mic-off": (icon, pressed) => {
    move(icon.children[4], pressed ? ["scale(.05)"] : ["translate(-2px,2px)"]);
    move(icon, pressed ? ["scale(1.15)"] : ["rotate(-6deg)", "rotate(6deg)"]);
  },
  "phone-off": (icon, pressed) => {
    move(icon, pressed ? ["translateY(16%) rotate(-14deg)", "rotate(5deg)"]
      : ["rotate(-12deg)", "rotate(12deg)", "rotate(-7deg)"]);
    if (pressed) trace(icon.children[1]);
  },
  "wifi-off": ({ children: [dot, inner, ...waves] }, pressed) => {
    [dot, inner, ...waves.slice(0, -1)].forEach((wave, i) =>
      move(wave, [pressed ? "scale(.4)" : "translateY(-1.5px)"], { delay: i * 24, duration: 165 }));
  },
  play: (icon, pressed) => move(icon, pressed
    ? ["translateX(-10%) scaleX(.7)", "translateX(16%) scaleX(1.12)"] : ["translateX(9%) scale(1.08)"]),
  pause: ({ children: [right, left] }, pressed) => {
    move(right, [pressed ? "translateX(-3px)" : "translateY(-2px)"]);
    move(left, [pressed ? "translateX(3px)" : "translateY(2px)"]);
  },
  "circle-pause": ({ children: [, left, right] }, pressed) => {
    move(left, [pressed ? "translateX(1px)" : "scaleY(1.6)"]);
    move(right, [pressed ? "translateX(-1px)" : "scaleY(1.6)"], { delay: 60 });
  },
  square: (icon, pressed) => move(icon, pressed ? ["scale(.48)", "scale(1.2)"] : ["rotate(12deg) scale(.84)"]),
  camera: (icon, pressed) => {
    move(icon.children[1], pressed ? ["scale(.08)", "scale(1.5)"] : ["scale(1.55)", "scale(.9)"]);
    move(icon, pressed ? ["translateY(8%) scaleY(.9)", "translateY(-5%)"] : ["rotate(6deg)"]);
  },
  sparkle: (icon, pressed) => twinkle([icon], pressed),
  "building-complex": ({ children: [lower, upper, door] }, pressed) => {
    move(door, [pressed ? "scaleX(.12)" : "scaleY(1.4)"], { origin: "bottom left" });
    for (const [i, pane] of [lower, upper].entries()) {
      move(pane, [pressed ? "scaleX(.12)" : "scaleX(1.7)"], { delay: i * 60 });
    }
  },
  "user-round": ({ children: [head, shoulders] }, pressed) => {
    move(head, pressed ? ["translateY(3px) scaleY(.8)", "translateY(-1px)"] : ["translate(2px,-1px)"]);
    move(shoulders, [pressed ? "scaleX(1.16)" : "translateX(-1px)"], { delay: 40 });
  },
  "user-round-plus": ({ children: [, head, vertical, horizontal] }, pressed) => {
    move(head, [pressed ? "translateY(2px)" : "translateY(-2px)"]);
    twinkle([horizontal, vertical], pressed);
  },
  "message-square-plus": (icon, pressed) => {
    const [, vertical, horizontal] = icon.children;
    move(icon, pressed ? ["scale(.8,1.1)", "scale(1.16,.96)"] : ["rotate(-8deg)"], { origin: "10% 90%" });
    twinkle([horizontal, vertical], pressed);
  },
  bot: ({ children: [antenna, , , , left, right] }, pressed) => {
    move(antenna, [pressed ? "rotate(40deg)" : "rotate(-24deg)", "rotate(10deg)"], { origin: "bottom right" });
    for (const eye of [left, right]) move(eye, [pressed ? "scale(1.2,1.7)" : "scaleY(.07)"], { duration: 170 });
  },
  agent: (icon, pressed) => {
    const eyes = icon.querySelector("g");
    if (eyes) move(eyes, pressed ? ["translateY(2px) scaleY(.25)", "translateY(-1px)"] : ["scaleY(.08)"], { duration: 190 });
    move(icon, pressed ? ["translateY(-8%)", "scale(1.06,.94)"] : ["rotate(-7deg)", "rotate(3deg)"]);
  },
  mark: (icon, pressed) => move(icon, pressed
    ? ["scale(.8) rotate(-12deg)", "scale(1.1) rotate(8deg)"]
    : ["rotate(-9deg) translateY(-5%)", "rotate(4deg)"]),
  plus: (icon, pressed) => twinkle([icon], pressed),
  x: (icon, pressed) => {
    const [a, b] = icon.children;
    if (pressed) move(icon, ["rotate(45deg) scale(.55)", "rotate(94deg) scale(1.1)"], { end: "rotate(90deg)" });
    else {
      move(a, ["rotate(18deg)"]);
      move(b, ["rotate(-18deg)"]);
    }
  },
  check: (icon, pressed) => {
    if (pressed) trace(icon.children[0], 0, true);
    move(icon, pressed ? ["scale(.72)", "scale(1.2)"] : ["rotate(-9deg) scale(1.12)"]);
  },
  "circle-check": ({ children: [circle, check] }, pressed) => {
    if (pressed) trace(check, 0, true);
    move(circle, [pressed ? "scale(1.1)" : "scale(.84)"]);
    move(check, [pressed ? "scale(.8)" : "scale(1.3)"]);
  },
};

function emojiMotion(icon: Element, pressed: boolean) {
  const emoji = icon.getAttribute("data-emoji");
  switch (emoji) {
    case "❤️": case "💚": case "🧡": case "🫶": case "😍": case "🥰":
      move(icon, pressed ? ["scale(.78)", "scale(1.35)"] : ["scale(1.18)", "scale(1)", "scale(1.12)"]);
      break;
    case "👋": case "👍": case "👎": case "💪": case "🤞":
      move(icon, pressed ? ["rotate(-25deg) scale(1.2)", "rotate(12deg)"] : ["rotate(16deg)", "rotate(-16deg)", "rotate(8deg)"],
        { origin: "bottom", duration: 315 });
      break;
    case "🚀": case "🎉": case "⚡":
      if (pressed) launch(icon, 1, -1);
      else move(icon, ["translate(-5%,5%)", "translate(12%,-12%)"]);
      break;
    case "✨": case "⭐": case "💡": case "🥳": case "🔥":
      move(icon, pressed ? ["scale(.7)", "scale(1.35) rotate(14deg)"] : ["rotate(-14deg) scale(1.15)", "rotate(8deg)"]);
      break;
    case "😂": case "🤣": case "😄": case "😭": case "😅":
      move(icon, pressed ? ["rotate(-22deg) scale(1.2)", "rotate(16deg)"] : ["translateY(-14%)", "translateY(3%)", "translateY(-10%)"]);
      break;
    case "✅": case "💯": case "📌": case "🛠️": case "📝":
      move(icon, pressed ? ["translateY(-12%)", "scale(1.15,.78)"] : ["rotate(-15deg)", "rotate(6deg)"], { origin: "bottom left" });
      break;
    case "🙏": case "🤝": case "👏": case "🙌":
      move(icon, pressed ? ["scaleX(.68)", "scaleX(1.2)"] : ["scaleX(1.18)", "scaleX(.87)", "scaleX(1.15)"]);
      break;
    case "🌱": case "🏆": case "☕": case "💬":
      move(icon, pressed ? ["scaleY(.72)", "scaleY(1.25)"] : ["translateY(-14%) rotate(6deg)"], { origin: "bottom" });
      break;
    case "🤯": case "🫠": case "😊": case "🗓️":
      move(icon, pressed ? ["scaleY(.62)", "rotate(-12deg) scale(1.16)"] : ["scale(1.13,.9)", "scale(.95,1.08)"]);
      break;
    case "🙃": case "⏳":
      move(icon, pressed ? ["rotate(180deg)"] : ["rotate(-22deg)", "rotate(12deg)"]);
      break;
    case "👀": case "😎": case "🤔": case "😮": case "🤖":
      move(icon, pressed ? ["scaleY(.4)", "scale(1.2)"] : ["translateX(-11%)", "translateX(12%)"]);
      break;
    default:
      move(icon, pressed ? ["scale(1.2,.7)", "translateY(-17%) scale(.98,1.2)"] : ["rotate(-12deg) scale(1.16)", "rotate(5deg)"]);
  }
}

function play(icon: Element, pressed: boolean) {
  const name = icon.getAttribute("data-motion") ?? Array.from(icon.classList)
    .find(c => c.startsWith("lucide-") && c !== "lucide-icon")?.slice(7);
  const motion = icon.hasAttribute("data-emoji") ? emojiMotion : name && motions[name];
  if (!motion) return;
  for (const animation of icon.getAnimations({ subtree: true })) {
    if (animation.id === "icon-motion" || animation.id === "icon-loop") animation.cancel();
  }
  motion(icon, pressed);
}

function isBoundary(target: EventTarget | null): target is Element {
  return target instanceof Element && (target.matches(control) || (target.matches(artwork) && !target.closest(control)));
}

function interact(target: EventTarget | null, pressed: boolean) {
  if (!(target instanceof Element)) return;
  const owner = target.closest(control);
  if (!owner) {
    if (!pressed && target.matches(artwork)) play(target, false);
    return;
  }
  if (owner.matches(":disabled, [aria-disabled=true], label:has(input:disabled)")) return;
  owner.querySelectorAll(artwork).forEach(icon => play(icon, pressed));
}

export function setupIconMotion() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const controller = new AbortController();
  const { signal } = controller;
  const options = { capture: true, signal };

  document.addEventListener("pointerenter", e => {
    if (!reduced.matches && e.pointerType !== "touch" && !e.buttons && isBoundary(e.target)) interact(e.target, false);
  }, options);
  document.addEventListener("pointerleave", e => {
    if (reduced.matches || !isBoundary(e.target)) return;
    for (const animation of e.target.getAnimations({ subtree: true })) {
      if (animation.id === "icon-loop") animation.cancel();
    }
  }, options);
  document.addEventListener("focusin", e => {
    if (!reduced.matches && e.target instanceof Element && e.target.matches(":focus-visible")) interact(e.target, false);
  }, options);
  // Start before a menu item can disappear. Keyboard and assistive clicks have no pointerdown.
  document.addEventListener("pointerdown", e => {
    if (!reduced.matches && e.button === 0 && e.isPrimary) interact(e.target, true);
  }, options);
  document.addEventListener("click", e => {
    if (!reduced.matches && e.detail === 0) interact(e.target, true);
  }, options);

  function stop() {
    for (const animation of document.getAnimations()) {
      if (animation.id === "icon-motion" || animation.id === "icon-loop") animation.cancel();
    }
  }
  reduced.addEventListener("change", stop, { signal });
  return () => {
    controller.abort();
    stop();
  };
}
