import { energy, mix, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

// Both sheets have the same rounded diagonal crease. Its two ends stay
// attached to the paper while the loose corner can curl independently.
function sheet(size: number, dx: number, dy: number, bow: number, lift: number) {
  const left = 20 - size, bottom = 2 + size;
  const x = left + dx, y = bottom + dy;
  const r = size / 6;
  return `M6 22a2 2 0 0 1-2-2Q${4 + bow} 12 4 4a2 2 0 0 1 2-2H${left}
    a2.4 2.4 0 0 1 1.704 .706L19.292 ${bottom - 1.706}A2.4 2.4 0 0 1 20 ${bottom}
    Q${20 + bow} ${10 + bottom / 2} 20 20a2 2 0 0 1-2 2Q12 ${22 - lift} 6 22Z
    M${left} 2C${left} ${2 + 3 * r} ${x} ${y - 3 * r} ${x} ${y - r}
    a${r} ${r} 0 0 0 ${r} ${r}C${x + 3 * r} ${y} ${20 - 3 * r} ${bottom} 20 ${bottom}`;
}

export const File: Drawing = root => {
  const page = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const turn = (1 - hold) * pulse(click, 0, .27, .54);
    const slap = (1 - hold) * pulse(click, .27, .52, .75);
    const flutter = (1 - hold) * pulse(click, .53, .7, .97);
    const free = (1 - hold) * (1 - pulse(click, 0, .27, .78));
    const look = free * (1 - .68 * over);
    const play = over * free * energy(t);
    const beat = t % 2.4;
    const flick = play * (pulse(beat, .16, .55, .86) + .55 * pulse(beat, .82, 1.02, 1.31));
    const ripple = play * wave(t, 1.2);
    const fold = free * (1.32 * near + .25 * open) + 1.35 * flick + .4 * ripple;

    // Pinch the edge, roll it deep across the page, then let the bottom
    // edge catch up and send one smaller ripple back to the corner.
    const size = 6 + fold - .85 * hold + 1.8 * turn - 1.18 * slap + .74 * flutter;
    const dx = 1.68 * x * look - .43 * fold - .65 * hold - 2.15 * turn + .32 * slap;
    const dy = 1.56 * y * look + .42 * fold + .9 * hold + 3.48 * turn - .35 * slap;
    const bow = 2.4 * x * look + 1.28 * ripple - 2.85 * hold + 1.02 * turn - 2 * slap + flutter;
    const lift = 1.32 * near * free - 1.84 * y * look + 1.86 * flick + 3.65 * hold - 1.65 * turn + 2.35 * slap;
    pose(root, {
      x: .56 * x * look, y: 1.14 * y * look + .7 * hold - .8 * turn,
      turn: 5 * x * look - 4 * flick + 2 * ripple - 8 * hold + 8 * turn - 4 * slap + flutter,
    });
    set(page, { d: sheet(size, dx, dy, bow, lift) });
  };
};

export const FileText: Drawing = root => {
  const page = path(root, "");
  const lines = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const feed = (1 - hold) * pulse(click, 0, .24, .54);
    const stop = (1 - hold) * pulse(click, .28, .51, .8);
    const free = (1 - hold) * (1 - pulse(click, 0, .24, .9));
    const look = free * (1 - .7 * over);
    const play = over * free * energy(t);
    const beat = t % 2.4;
    const returnKey = play * pulse(beat, .97, 1.14, 1.46);
    const roll = play * wave(t, 1.2);
    const ready = free * mix(near, 1, .86 * open);
    const fold = 6 - .4 * ready + .68 * open * free - .15 * feed + .7 * hold + .28 * roll;
    pose(root, {
      x: .7 * x * look, y: y * look + 1.35 * hold - 1.35 * feed + .58 * stop - .72 * returnKey,
      turn: 5 * x * look - 4 * hold + 3 * feed + 2 * roll,
    });
    const dx = .58 * x * look + .4 * ready + .5 * feed;
    const dy = .93 * y * look + .65 * returnKey;
    set(page, { d: sheet(fold, dx, dy, 1.25 * x * look - 1.7 * hold, 2.1 * hold - 1.3 * feed) });

    // A line of type runs out in short bursts. On release the three rows
    // spring out of the left margin in order, including on a keyboard tap.
    function row(i: number, length: number) {
      const phase = beat - .27 * i;
      const type = play * (ramp(phase, 0, .15) - .48 * ramp(phase, .16, .26) - .52 * ramp(phase, .33, .47));
      const strike = (1 - hold) * pulse(click - .105 * i, 0, .22, .62);
      const settle = (1 - hold) * pulse(click - .105 * i, .27, .48, .78);
      const start = 8 + .4 * x * look + .3 * roll + .72 * i * hold - .5 * strike;
      const height = 9 + 4 * i + .86 * y * look + .45 * (1 - i) * hold - .72 * strike + .2 * settle;
      const delay = (1 - hold) * pulse(click, 0, .08, .14 + .1 * i);
      const typed = length - (i ? 4.1 : 1.7) * type;
      const width = mix(typed, 1.5 + .54 * i, hold + .41 * i * delay) + (i ? 1.16 : 1.86) * strike - .72 * settle;
      return `M${start} ${height}h${width}`;
    }
    set(lines, { d: row(0, 2 + 1.26 * ready + .9 * open * free + .45 * x * look)
      + row(1, 8 - .65 * ready + .82 * x * look)
      + row(2, 8 - 2.57 * ready + 1.38 * x * look + 1.86 * play - 1.1 * open * free) });
  };
};

export const CodeXml: Drawing = root => {
  const brackets = path(root, "");
  const slash = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const split = (1 - hold) * pulse(click, 0, .23, .5);
    const snap = (1 - hold) * pulse(click, .25, .48, .71);
    const echo = (1 - hold) * pulse(click, .48, .68, .98);
    const free = (1 - hold) * (1 - pulse(click, 0, .23, .81));
    const look = free * (1 - .72 * over);
    const play = over * free * energy(t);
    const beat = t % 2.1;
    const read = play * (pulse(beat, 0, .23, .49) - pulse(beat, .42, .66, .97));
    const scan = play * wave(t, 1.05);
    const ready = mix(near, 1, .7 * open) * free;
    const dx = x * look, dy = y * look;
    const cx = 12 + .8 * dx + .94 * read;
    pose(root, { x: .93 * dx, y: 1.24 * dy });

    // Read from the opening bracket through the slash to the closing one.
    // Rake the two inner tips with the slash to keep the counters open.
    function bracket(side: number) {
      const bite = play * pulse(beat - (side + 1) * .22, 0, .16, .37);
      const apex = 10 + .81 * ready - 1.62 * hold - 1.23 * bite + 1.26 * split - 1.14 * snap + .54 * echo;
      const inside = 6 - 1.18 * hold - .83 * bite + .6 * split - .44 * snap + .34 * echo;
      const half = 4 + 1.28 * ready + .52 * open * free + 1.2 * hold - .84 * split + .35 * bite - .58 * side * scan;
      const cy = 12 + .9 * side * dx - 1.05 * bite - .94 * side * snap;
      const rake = .57 * ready + .5 * split + .21 * dy + .24 * scan + .25 * hold;
      const tip = cx + side * inside;
      return `M${tip + rake} ${cy - half}L${12 + .76 * read + side * apex} ${cy}L${tip - rake} ${cy + half}`;
    }
    set(brackets, { d: bracket(-1) + bracket(1) });

    // Bow the slash between the pinched brackets, then whip it straight.
    const lean = 2.5 + .78 * ready - .36 * hold + 1.8 * split - .47 * snap + .75 * echo + .71 * scan;
    const half = 8 + .64 * ready - 2.37 * hold + 1.25 * split - .84 * snap + .6 * echo;
    const cy = 12 + .76 * dy + 1.04 * scan - 1.15 * split + .8 * snap;
    const bend = 1.14 * dx + .69 * read - 1.07 * hold + 2.7 * split - 1.03 * snap + .94 * echo;
    set(slash, { d: `M${cx + lean} ${cy - half}Q${cx + bend} ${cy} ${cx - lean} ${cy + half}` });
  };
};

// The bottom yields independently of the two rounded corners. Dropping
// one lip and lifting the other tips the tray without moving its base.
function tray(half: number, rim: number, floor: number, dip: number, spread: number, tilt: number) {
  const left = 12 - half, right = 12 + half;
  const side = floor - 2;
  // Match the tangent of the curved floor at both quarter-circle bends.
  const joint = floor - 2.21 * dip / (half - 2);
  return `M${left - spread} ${rim + tilt}Q${left} ${(rim + side + tilt) / 2} ${left} ${side}
    C${left} ${floor - .895} ${left + .895} ${joint} ${left + 2} ${floor}
    Q12 ${floor + 2 * dip} ${right - 2} ${floor}
    C${right - .895} ${joint} ${right} ${floor - .895} ${right} ${side}
    Q${right} ${(rim + side - tilt) / 2} ${right + spread} ${rim - tilt}`;
}

export const Download: Drawing = root => {
  const arrow = path(root, "");
  const basket = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const dive = (1 - hold) * pulse(click, 0, .15, .3);
    const drop = (1 - hold) * pulse(click, 0, .28, .5);
    const impact = (1 - hold) * pulse(click, .1, .34, .55);
    const bounce = (1 - hold) * pulse(click, .3, .52, .72);
    const land = (1 - hold) * pulse(click, .52, .69, .96);
    const free = (1 - hold) * (1 - pulse(click, 0, .28, .89));
    const look = free * (1 - .66 * over);
    const play = over * free * energy(t);
    const beat = t % 2.4;
    const rise = play * (pulse(beat, 0, .22, .39) + .58 * pulse(beat, .52, .75, 1.09));
    const fall = play * pulse(beat, .25, .49, .72);
    const bob = play * wave(t, 1.2);
    const dx = x * look, dy = y * look;
    const ready = near * free;

    // The point arrives before the shaft and the tray. Flatten the wings
    // against the weight of the shaft, then let the catch throw it back.
    const load = impact + .71 * fall + .34 * land;
    const tip = 15 - .7 * ready + 1.65 * dy - 2.52 * rise + 3.32 * fall + .72 * bob
      - 2.37 * hold + 3.57 * drop - 1.94 * bounce + land - .3 * open * free;
    const tail = 3 + .8 * dy - 1.35 * rise + .5 * bob - 1.2 * hold + 4.81 * load - 1.36 * bounce;
    const cx = 12 + (2.18 - 1.55 * load) * dx;
    const span = 5 + .76 * ready + .44 * rise + 1.15 * hold - 1.7 * dive + .35 * load - .8 * bounce;
    const depth = 5 - .74 * dy - .4 * ready - 1.65 * hold + 1.62 * dive - 1.28 * load + .82 * bounce;
    const elbow = tip - depth / 2 + .9 * hold - .83 * dive + 1.27 * load;
    set(arrow, {
      d: `M${12 - dx} ${tail}Q${12 - .4 * dx} ${tip - 4} ${cx} ${tip}
          M${cx - span} ${tip - depth + dx}Q${cx - span / 2} ${elbow} ${cx} ${tip}
          Q${cx + span / 2} ${elbow} ${cx + span} ${tip - depth - dx}`,
    });
    const floor = 21 - .56 * ready - .73 * hold - 1.14 * load - .72 * bounce;
    const dip = .93 * ready + .55 * bob + .35 * hold + 2.8 * load - .8 * bounce;
    const rim = 15 - 1.2 * ready + .88 * dy - rise - 3.16 * hold - 2.18 * load + 1.17 * bounce;
    set(basket, { d: tray(9 + .66 * load, rim, floor, dip, .82 * ready + .61 * hold + 1.42 * load, 1.75 * dx) });
  };
};

export const Share: Drawing = root => {
  const arrow = path(root, "");
  const basket = path(root, "");

  return ({ near, x, y, over, open, hold, sleep, t, click }) => {
    const toss = (1 - hold) * pulse(click, 0, .29, .62);
    const trail = (1 - hold) * pulse(click, .12, .4, .76);
    const land = (1 - hold) * pulse(click, .38, .61, .82);
    const spring = (1 - hold) * pulse(click, .6, .78, 1);
    const free = (1 - hold) * (1 - pulse(click, 0, .29, .89));
    const look = free * (1 - .64 * over);
    const play = over * free * energy(t);
    const beat = t % 2.25;
    const wind = play * pulse(beat, 0, .21, .4);
    const hop = play * pulse(beat, .21, .44, .77);
    const settle = play * pulse(beat, .5, .75, 1.04);
    const sway = play * wave(t, 1.125);
    const dx = x * look, dy = y * look;
    const ready = near * free;

    // Draw the arrow down into the palms. On the toss the tip leads,
    // the tail follows in an arc and the two palms flick open in turn.
    const crouch = hold + .52 * wind + .25 * settle + .49 * land + .38 * sleep * free;
    const lift = toss + .78 * hop + .37 * spring;
    const tip = 2 + 1.1 * ready + 1.5 * dy + 4.24 * crouch - 2.07 * lift - .52 * sway;
    const tail = 15 + .7 * dy + 2.38 * crouch - 6.35 * trail - 3.12 * hop - 1.67 * spring - open * free;
    const span = 4 + .86 * ready - .52 * crouch - .83 * lift + 1.69 * trail;
    const depth = 4 + .55 * ready - .93 * crouch + 1.8 * lift - 1.27 * trail;
    const bend = 1.28 * crouch - 1.32 * lift + .95 * trail;
    const flex = 2.15 * dx + 1.6 * sway - 2.82 * toss + 2.14 * trail;
    pose(arrow, { turn: 15 * dx + 5 * sway - 7 * wind + 11 * hop - 5 * hold + 17 * toss - 6 * land });
    set(arrow, {
      d: `M12 ${tip}Q${12 + flex} ${(tip + tail) / 2} 12 ${tail}
          M${12 - span} ${tip + depth}q${span / 2} ${bend - depth / 2} ${span} ${-depth}
          q${span / 2} ${bend + depth / 2} ${span} ${depth}`,
    });
    const rim = 12 + 1.28 * dy + 1.97 * crouch - 2.96 * toss + 2.53 * trail - 1.76 * hop;
    const floor = 22 - .89 * ready - .8 * crouch - 1.95 * lift + .82 * trail;
    const dip = .62 * ready + 1.54 * crouch - 1.55 * lift + 1.07 * trail;
    const spread = 1.38 * ready - .21 * crouch + 2.52 * lift + .78 * trail;
    set(basket, { d: tray(8, rim, floor, dip, spread, 1.48 * dx + sway - 2.5 * toss + 2.7 * trail) });
  };
};
