import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing } from "@whimsical-icons/lucide-svelte/runtime";

export const Bubbles: Drawing = root => {
  // Reuse the three pieces of the actual mark, including their theme colors.
  const speech = part(root, "use", { href: "/mark.svg#speech" });
  const answer = part(root, "use", { href: "/mark.svg#answer" });
  const spark = part(root, "use", { href: "/mark.svg#glint" });
  const echo = part(root, "use", { href: "/mark.svg#glint", style: "--mark-star:var(--accent)" });

  return ({ near, x, y, over, open, t, click, hold }) => {
    const burst = (1 - hold) * pulse(click, 0, .26, .64);
    const catchUp = (1 - hold) * pulse(click, .27, .53, .91);
    const free = 1 - hold - burst;
    const talk = over * free * energy(t);
    const beat = t % 1.82;
    const ask = talk * (pulse(beat, .02, .19, .48) + .52 * pulse(beat, .33, .48, .69));
    const reply = talk * (pulse(beat, .61, .84, 1.2) + .75 * pulse(beat, 1, 1.19, 1.54));
    const breath = talk * wave(t, 1.82);
    const gap = near * free * (1.7 + .6 * open) - 3.1 * hold + 3.2 * burst - 1.8 * catchUp;
    pose(speech, {
      cx: 31, cy: 36, x: -gap + 2.8 * x * free, y: -gap - 2.7 * ask,
      turn: 6 * y * free - 7 * ask - 10 * burst, sx: 1 + .085 * ask - .08 * reply, sy: 1 - .14 * hold + .08 * breath,
    });
    pose(answer, {
      cx: 33, cy: 28, x: gap - 1.6 * x * free, y: gap + 2.4 * reply + 3 * y * free,
      turn: 7 * x * free + 9 * reply + 13 * burst, sx: 1 + .1 * reply - .08 * ask, sy: 1 - .14 * hold - .065 * breath,
    });

    // The glint passes between speakers. Squeezing the bubbles traps it
    // until release, when a tiny second star breaks free.
    const size = 1 + .11 * near * free - .5 * hold + .21 * burst - .11 * catchUp;
    pose(spark, {
      cx: 32, cy: 32, x: 5 * x * free + 3 * (reply - ask), y: 5 * y * free + 2 * (reply - ask),
      turn: 14 * (x + y) * free + 12 * breath - 24 * hold + 21 * burst - 10 * catchUp,
      sx: size + .14 * (ask - reply), sy: size + .16 * (reply - ask),
    });
    const drift = catchUp ? ramp(click, .2, .92) : 0;
    pose(echo, {
      cx: 32, cy: 32, x: 12 + 10 * drift, y: -12 - 10 * drift, turn: 75 * drift,
      sx: .45 * catchUp,
    });
  };
};

export const Robot: Drawing = root => {
  const wire = path(root, "", { "stroke-width": 2, stroke: "currentColor", fill: "none" });
  const tip = part(root, "circle");
  const ears = [-1, 1].map(side => part(root, "rect", { x: 14 + 13 * side, y: 15, width: 4, height: 6, rx: 2 }));
  const head = part(root, "rect", { x: 4, y: 9, width: 24, height: 17, rx: 7 });
  const eyes = [-1, 1].map(() => path(root, "", { fill: "var(--visor)" }));

  return ({ near, x, y, over, t, hold, click }) => {
    const heart = (1 - hold) * (ramp(click, .02, .21) - ramp(click, .65, .95));
    const pop = (1 - hold) * (pulse(click, 0, .18, .4) - .5 * pulse(click, .4, .56, .8));
    const live = over * (1 - hold) * energy(t);
    const beat = t % 2.6;
    const ping = live * (pulse(beat, .01, .19, .45) + .7 * pulse(beat, .45, .58, .84));
    const blink = over * pulse(beat, 1.55, 1.64, 1.79);
    const rock = live * wave(t, 1.3);
    const free = 1 - hold - heart;
    const stretch = .06 * ping - .15 * hold + .07 * pop;
    pose(root, { cx: 16, cy: 23, turn: 5 * x * free + 4 * rock, y: -1.2 * ping + .7 * hold });
    pose(head, { cx: 16, cy: 25, sx: 1 - .42 * stretch, sy: 1 + stretch });
    const swing = 5 * x * free + 3.4 * rock + 5 * pop;
    const top = 5.5 + 1.25 * y * free + 4.3 * hold - 1.1 * ping - 1.1 * pop;
    set(wire, { d: `M16 12Q${16 - swing * .25} 7 ${16 + swing} ${top}` });
    set(tip, { cx: 16 + swing, cy: top, r: 2.3 + .55 * near - .72 * hold + .65 * ping });
    for (let i = 0; i < ears.length; i++) {
      const side = 2 * i - 1;
      pose(ears[i], { cx: 16, cy: 18, x: -side * (.4 * ping + 1.8 * hold), y: 2 * y * free + side * 2 * rock, sx: 1, sy: 1 + .4 * ping + .3 * pop });
    }

    // Join the inner edges before the lobes grow, so the heart never looks
    // broken. Separate fills allow the mirrored edges to overlap slightly.
    const join = ramp(heart, .01, .43);
    function eye(side: number) {
      const cx = 16 + side * (4.15 - hold) + 3.1 * x * free;
      const cy = 17.1 + 1.8 * y * free - 9 * stretch;
      const r = 1.85 + .4 * near + .5 * hold;
      const squash = 1 - Math.max(.77 * hold, .9 * blink);
      const cap = (1.25 + .2 * near) * squash;
      const high = (1.25 + r * 4 / 3) * squash;
      const point = (dx: number, dy: number, hx: number, hy: number) =>
        `${mix(cx + side * dx, 16 + side * (hx || -.18), hx ? heart : join)} ${mix(cy + dy, hy - pop, heart)}`;
      return `M${point(-r, cap, 0, 23)}C${point(-r, high, 3, 20)} ${point(r, high, 6.8, 18)} ${point(r, cap, 6.8, 15)}
        L${point(r, -cap, 6.8, 15)}C${point(r, -high, 6.8, 11)} ${point(-r, -high, 2.1, 10.5)} ${point(-r, -cap, 0, 14)}Z`;
    }
    set(eyes[0], { d: eye(-1) });
    set(eyes[1], { d: eye(1) });
  };
};
