import { clamp, energy, mix, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

// Both arms meet the shaft at the point. Lean leads with one arm, while
// bow bends the two elbows together without moving their ends.
function chevron(x: number, y: number, dx: number, span: number, lean: number, bow = 0) {
  const top = dx + lean;
  const bottom = dx - lean;
  return `M${x + top} ${y - span}q${bow - top / 2} ${span / 2} ${-top} ${span}q${bow + bottom / 2} ${span / 2} ${bottom} ${span}`;
}

export const ArrowRight: Drawing = root => {
  const shaft = path(root, "");
  const head = path(root, "");

  return ({ near, x, y, over, sleep, hold, t, click }) => {
    const dash = (1 - hold) * pulse(click, 0, .22, .56);
    const trail = (1 - hold) * pulse(click, .14, .36, .59);
    const brake = (1 - hold) * pulse(click, .42, .62, .92);
    const free = (1 - hold) * (1 - ramp(click, 0, .22) + ramp(click, .44, .88));
    const look = free * (1 - .65 * over);
    const wake = pulse(sleep, 0, .14, .9);
    const droop = free * sleep;

    // Two quick strides. Each elbow comes forward as the tail kicks back.
    const beat = t % 1.92;
    const play = over * free * energy(t);
    const first = play * pulse(beat, 0, .2, .42);
    const second = play * pulse(beat, .33, .56, .86);
    const stride = first + second;
    const kick = play * (pulse(beat, .1, .31, .52) + pulse(beat, .48, .71, 1))
      + .68 * free * (1 - over) * pulse(sleep, 0, .055, .2);
    const sway = play * wave(t, .96);
    const reach = mix(near * look + .85 * stride, 1.3 * free, wake);
    const tip = 19 + 1.65 * reach + x * look + .5 * sway - 2 * droop - 3.4 * hold + 3.5 * dash - brake;
    const level = 12 + 2.1 * droop - .9 * reach + .55 * kick + .7 * brake;
    const span = 7 - reach - .8 * droop + .95 * hold - 2.1 * dash + .8 * brake;
    const lean = x * look + 1.85 * (first - second) + .55 * sway - 1.5 * droop;
    pose(root, { turn: 13 * y * look - 4 * stride + 3 * brake });
    set(head, { d: chevron(tip, level, -7 - .7 * reach + 2.15 * hold - 1.8 * dash, span, lean, 1.35 * reach - .75 * hold) });

    // The last piece of the shaft falls behind, then catches up.
    const tail = 5 + 1.35 * x * look - 1.5 * reach + 3.5 * kick - hold - 1.5 * dash + 5.4 * trail;
    const heel = 12 - .85 * y * look - 2.6 * kick + .85 * hold + 1.3 * brake;
    const bow = 2.15 * reach - 2.28 * hold + 1.9 * droop + sway;
    const streak = trail ? `M${tail - 6.6 * trail} ${heel}h${2.9 * trail}` : "";
    set(shaft, { d: `M${tail} ${heel}C${tail + 4} ${heel + bow} ${tip - 6} ${level} ${tip} ${level}${streak}` });
  };
};

export const ArrowLeft: Drawing = root => {
  const head = path(root, "");
  const shaft = path(root, "");

  return ({ near, x, y, over, hold, t, click, sleep }) => {
    const slip = (1 - hold) * pulse(click, 0, .23, .61);
    const whip = (1 - hold) * pulse(click, .08, .37, .66);
    const settle = (1 - hold) * pulse(click, .47, .68, .97);
    const free = (1 - hold) * (1 - ramp(click, 0, .23) + ramp(click, .41, .92));
    const beat = t % 2.35;
    const play = free * over * energy(t);
    const glance = play * pulse(beat, 0, .27, .63);
    const retreat = play * pulse(beat, .28, .59, 1.08);
    const drift = play * wave(t, 2.35);
    const look = free * (1 - .64 * over);

    // Look back over a rising shoulder. The point retreats first, pulling
    // the hooked end of the shaft through and up behind it.
    const curl = .45 * near * look + .67 * glance - .48 * retreat + .17 * drift + .45 * hold - .42 * whip + .39 * settle;
    const tip = 5 + 1.5 * sleep * free + (1.3 * x - near) * look + 1.4 * glance - 2.3 * retreat + 2.85 * hold - 3.25 * slip + .8 * settle;
    const level = 12 + 1.7 * sleep * free - 2.25 * curl + y * look - 1.7 * slip + 3.15 * hold;
    const span = 7 + .85 * near * look - .85 * curl - 1.75 * slip + 1.5 * hold;
    const lean = 1.25 * y * look - 1.5 * curl + .4 * retreat + .65 * hold;
    pose(root, { turn: -14 * y * look + 5 * drift - 5 * slip });
    set(head, { d: chevron(tip, level, 7 - 1.25 * near * look + .9 * slip - 2.1 * hold - 1.45 * whip, span, lean, 1.7 * curl) });
    const tail = 19 + 1.7 * x * look + glance - 2.1 * retreat - 2.7 * whip + .8 * drift;
    const end = 12 + 3.25 * curl - y * look + .5 * hold;
    set(shaft, { d: `M${tip} ${level}C${tip + 6} ${level - 1.12 * hold} ${tail + 1.1 * Math.abs(curl)} ${level - 1.1 * curl - 4.2 * hold} ${tail} ${end}` });
  };
};

export const ArrowLeftRight: Drawing = root => {
  const lanes = [-1, 1].map(side => ({ side, head: path(root, ""), shaft: path(root, "") }));

  return ({ near, x, y, over, open, hold, t, click }) => {
    // The two messages take turns travelling out. During a trade, pull
    // their tails clear of the centre before the points change lanes.
    const swap = (1 - ramp(hold, 0, .79)) * pulse(click, 0, .42, .94);
    const pass = 4 * swap * (1 - swap) * (1 - hold);
    const free = (1 - hold) * (1 - ramp(click, 0, .23) + ramp(click, .71, 1));
    const look = free * (1 - .6 * over);
    const beat = t % 2.15;
    const play = free * over * energy(t) * (1 - .36 * open);
    const call = play * pulse(beat, 0, .21, .63);
    const reply = play * pulse(beat, .39, .67, 1.13);
    const drift = play * wave(t, 2.15, -.18);
    const spring = (1 - hold) * pulse(click, .69, .86, 1);
    for (const { side, head, shaft } of lanes) {
      const run = side < 0 ? call : reply;
      const wait = side < 0 ? reply : call;
      const chase = play * (side < 0 ? pulse(beat, .1, .36, .72) : pulse(beat, .5, .83, 1.22));
      const tip = 12 + side * (8 + 1.55 * run - 1.4 * wait + 1.65 * pass - 2.7 * hold + spring) + 1.75 * x * look + .72 * drift;
      const level = 12 + side * (5 - 10 * swap - 1.98 * near * look + run - .5 * wait + .25 * hold) + 1.2 * y * look;
      const tail = 12 - side * (8 - 10.95 * pass - 2.35 * near * look - 4.8 * chase + 1.1 * hold) - .5 * x * look;
      const end = 12 + side * (5 - 10 * swap + 1.25 * near * look + .62 * hold + .6 * chase) - .85 * y * look + .55 * drift;
      const depth = 4 + .95 * run - .9 * wait - .85 * hold;
      const span = 4 - .35 * run + .35 * (wait + hold);
      set(head, { d: chevron(tip, level, -side * depth, span, .5 * near * look - .4 * hold) });
      set(shaft, { d: `M${tip} ${level}Q${(tip + tail) / 2} ${level - .9 * side * hold} ${tail} ${end}` });
    }
  };
};

export const ArrowDown: Drawing = root => {
  const head = path(root, "");
  const cord = path(root, "");

  return ({ near, x, y, over, hold, t, click }) => {
    const drop = (1 - hold) * pulse(click, 0, .2, .4);
    const impact = (1 - hold) * (pulse(click, .15, .31, .5) + .48 * pulse(click, .55, .69, .91));
    const rebound = (1 - hold) * pulse(click, .32, .48, .69);
    const free = (1 - hold) * (1 - ramp(click, 0, .19) + ramp(click, .54, .94));
    const beat = t % 2.2;
    const play = over * free * energy(t);
    const swing = play * wave(t, 2.2);
    const tug = play * pulse(beat, 0, .24, .5);
    const bounce = play * pulse(beat, .32, .53, .94);
    const look = free * (1 - .7 * over);

    // Suspend the arrow by its tail. The cord goes slack just as the
    // point lands, and the two arms flatten against the bottom.
    const angle = 14 * x * look + 9 * swing + 5 * rebound;
    pose(root, { cx: 12, cy: 5, turn: -angle });
    const top = 5 + 1.6 * y * look + 2.5 * impact - 2 * rebound - 2.1 * hold + 1.5 * bounce;
    const tip = 19 + (2.38 * near + 1.3 * y) * look - 3.25 * tug + 2.18 * bounce - 4.15 * hold + 2.8 * drop + 1.5 * impact - 2.3 * rebound;
    const spread = -1.97 * near * look - 1.2 * tug + 1.62 * bounce + .65 * hold - 1.7 * drop + 2.5 * impact;
    const span = 7 + spread;
    const level = tip - 7 + 1.05 * spread - .4 * hold;
    const elbow = (level + tip) / 2 + 1.9 * impact - 1.1 * hold + .76 * bounce;
    set(head, { d: `M${12 + span} ${level}Q${12 + span / 2} ${elbow} 12 ${tip}Q${12 - span / 2} ${elbow} ${12 - span} ${level}` });
    set(cord, { d: `M12 ${top}Q${12 - .115 * angle + 3.15 * hold - 2.6 * impact} 11 12 ${tip}` });
  };
};

export const LogOut: Drawing = root => {
  const head = path(root, "");
  const shaft = path(root, "");
  const door = path(root, "");

  return ({ near, x, y, over, hold, t, click }) => {
    // Get the door closed while the selected menu item is still visible.
    const exit = (1 - hold) * pulse(click, 0, .19, .52);
    const shut = (1 - hold) * pulse(click, .08, .265, .54);
    const rebound = (1 - hold) * pulse(click, .34, .55, .87);
    const free = (1 - hold) * (1 - ramp(click, 0, .19) + ramp(click, .47, .91));
    const beat = t % 2.5;
    const play = free * over * energy(t);
    const peek = play * pulse(beat, 0, .26, .73);
    const step = play * pulse(beat, .24, .57, 1.02);
    const swing = play * pulse(beat, .42, .84, 1.4);
    const sway = play * wave(t, 2.5);
    const look = free * (1 - .65 * over);

    // The arrow pulls into the opening on press. Close the two halves
    // of the leading edge only when the tail has cleared the doorway.
    const fold = .38 * near * free - .28 * peek + .23 * swing + .16 * hold + shut + .095 * sway;
    const edge = 9 + 1.15 * x * look - 2.55 * peek - .5 * swing - 1.35 * hold - 1.45 * exit + .7 * shut - 1.85 * rebound;
    const inset = -1.25 * near * free + 1.65 * peek + 2.7 * swing + 1.8 * shut + .5 * hold;
    const gap = (9 - inset) * (1 - clamp(fold));
    const hinge = 12 + 1.3 * y * look;
    set(door, { d: `M${edge} ${hinge + gap}V${hinge + 9 - inset}L5 21a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2L${edge} ${hinge - 9 + inset}V${hinge - gap}` });
    const tip = 21 + 1.35 * x * look - 2.3 * peek + 1.5 * step - 3.6 * hold + 2.5 * exit - 1.5 * rebound;
    const level = 12 + 2.25 * y * look + .66 * sway;
    const tail = 9 + 2.25 * near * free - 2.5 * peek + 1.9 * step + 2.1 * swing - 2.3 * hold + 2.85 * exit + 3.35 * shut - 1.6 * rebound;
    const narrow = .65 * near * look + .55 * step - 1.35 * hold + .9 * exit - .7 * rebound;
    set(head, { d: chevron(tip, level, -5 - .74 * narrow, 5 - narrow, 1.05 * y * look, hold - .7 * exit) });
    set(shaft, { d: `M${tip} ${level}Q${(tail + tip) / 2} ${level + 1.7 * hold} ${tail} ${12 + .6 * y * look}` });
  };
};

export const ExternalLink: Drawing = root => {
  const corner = path(root, "");
  const arrow = path(root, "");
  const frame = path(root, "");

  return ({ near, x, y, over, hold, t, click }) => {
    const fling = (1 - hold) * pulse(click, 0, .23, .55);
    const follow = (1 - hold) * pulse(click, .14, .38, .66);
    const snap = (1 - hold) * pulse(click, .41, .6, .91);
    const free = (1 - hold) * (1 - ramp(click, 0, .23) + ramp(click, .47, .9));
    const beat = t % 2.1;
    const play = over * free * energy(t);
    const pull = play * pulse(beat, 0, .23, .44);
    const toss = play * pulse(beat, .22, .46, .85);
    const spring = play * pulse(beat, .45, .7, 1.05);
    const drift = play * wave(t, 2.1);
    const look = free * (1 - .65 * over);
    const across = (x + y) * look;
    const along = (x - y) * look;

    // Draw the corner into the square like a slingshot. The open ends
    // of the frame spring apart behind the departing diagonal.
    const thrust = 1.05 * near * look + .8 * along - 2.25 * pull + 1.55 * toss - 2.8 * hold + 2.4 * fling - 1.4 * snap + .58 * drift;
    const tip = 21 + thrust + 1.25 * across;
    const top = 3 - thrust + 1.25 * across;
    const reach = 6 + 1.2 * near * look - pull + 1.1 * toss - .85 * hold + 1.8 * fling + .55 * drift;
    const bend = 1.15 * near * look + 1.5 * toss - 1.05 * hold + 2.2 * fling - .85 * snap;
    set(corner, { d: `M${tip - reach} ${top + bend - across}L${tip} ${top}l${-bend - across} ${reach}` });
    const tail = 10 + 1.7 * near * look - 2 * pull + 3.2 * spring - 1.92 * hold + 5.5 * follow - 1.7 * snap;
    const flex = .68 * across + .62 * drift - hold + .85 * snap;
    set(arrow, { d: `M${tail} ${24 - tail}Q${15.5 + flex} ${8.5 + flex} ${tip} ${top}` });
    const draw = near * look + 1.3 * pull - 1.35 * spring + 1.55 * hold - 1.4 * follow + 1.25 * snap;
    const gap = 1.7 * near * look + 1.2 * pull + 1.7 * toss - .76 * spring + 2.6 * hold + 2.6 * fling + .65 * snap;
    set(frame, { d: `M${18 - draw + across} ${13 + gap}Q18 17 18 19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Q7 6 ${11 - gap} ${6 + draw + across}` });
  };
};
