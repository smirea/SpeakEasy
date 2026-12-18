import { energy, mix, part, path, pose, pulse, set, wave, type Drawing } from "./art.ts";

export const Plus: Drawing = root => {
  const arms = path(root, "");

  return ({ near, x, y, over, hold, t, click }) => {
    const pop = (1 - hold) * pulse(click, 0, .26, .53);
    const recoil = (1 - hold) * pulse(click, .26, .47, .7);
    const echo = (1 - hold) * pulse(click, .5, .67, .95);
    const free = (1 - hold) * (1 - pulse(click, 0, .27, .8));
    const look = free * (1 - .62 * over);
    const dx = look * x, dy = look * y;

    // Alternate which pair reaches out as the hub winds up and clicks back.
    const beat = t % 1.95;
    const play = free * over * energy(t);
    const wind = play * (pulse(beat, 0, .2, .35) + .65 * pulse(beat, .42, .58, .72));
    const tick = play * (pulse(beat, .2, .36, .58) + .7 * pulse(beat, .58, .73, 1.03));
    const turn = 12 * pop - 7 * recoil + 3 * echo - 10 * hold - 12 * wind + 8 * tick;
    pose(root, { x: 1.45 * dx, y: 1.45 * dy, turn: turn + 3 * play * wave(t, 1.47) });

    // The crossbar bows under pressure. Let the stem spring upright
    // first and have the crossbar snap past it on the return stroke.
    const bow = 2 * hold - 1.65 * pop + 1.2 * recoil + wind - tick - 1.7 * dy;
    const lag = .85 * wind - .6 * tick - 1.4 * pop + 1.1 * recoil;
    const radius = 7 + .43 * near * free - .91 * hold + 2.42 * pop - .8 * recoil + .58 * echo;
    const stretch = play * wave(t, 1.16) + .9 * (wind - tick);
    const w = radius + stretch + .65 * Math.abs(dx) + .55 * hold;
    const h = radius - stretch + .65 * Math.abs(dy) - .2 * hold;
    set(arms, {
      d: `M${12 - w + dx} ${12 + bow - lag}q${w} ${lag - 2 * bow} ${2 * w} ${2 * lag}
          M${12 - 1.7 * dx} ${12 - h + dy}q${3.4 * dx} ${h} 0 ${2 * h}`,
    });
  };
};

export const X: Drawing = root => {
  const blades = path(root, "");

  return ({ near, x, y, over, hold, t, click }) => {
    const cut = (1 - hold) * (pulse(click, 0, .22, .46) + .31 * pulse(click, .46, .6, .78));
    const spring = (1 - hold) * (pulse(click, .22, .42, .63) + .14 * pulse(click, .63, .78, .96));
    const free = (1 - hold) * (1 - pulse(click, 0, .23, .71));
    const look = free * (1 - .64 * over);
    const play = over * free * energy(t);
    const beat = t % 2.1;
    const snip = play * (pulse(beat, .05, .22, .41) + .78 * pulse(beat, .44, .58, .82));
    const rock = play * wave(t, 1.05);

    // The blades stay straight through the pivot. Only the two grips curl.
    const angle = (45 + 7 * near * free + 3 * rock - 22 * snip + 12 * hold - 22 * cut + 9 * spring) * Math.PI / 180;
    const width = Math.sin(angle), height = Math.cos(angle);
    const tip = 6 * Math.SQRT2 + (.9 * near - y) * look + snip + 1.05 * cut;
    const grip = 6 * Math.SQRT2 + .8 * y * look - .7 * hold;
    const hook = 1.2 * (near * free + snip + spring) + 2.75 * hold + 2.3 * cut;
    pose(root, { x: .55 * x * look, y: .9 * y * look + hold - .85 * cut, turn: 11 * x * look + 4 * rock - 6 * cut + 4 * spring });
    function blade(side: number) {
      const dx = width * side;
      return `M${12 - dx * tip} ${12 - height * tip}L12 12q${dx * grip} ${height * grip} ${dx * (grip - hook)} ${height * grip + width * hook}`;
    }
    set(blades, { d: blade(-1) + blade(1) });
  };
};

export const Ellipsis: Drawing = root => {
  const dots = [5, 12, 19].map(cx => part(root, "circle", { cx, cy: 12, r: 1 }));

  return ({ x, y, over, open, hold, t, click }) => {
    // Rotate the row into a stack without letting the dots pass through
    // one another. Project the gaze onto the stack as it stands up.
    const free = (1 - hold) * (1 - pulse(click, 0, .28, .9));
    const look = free * (1 - .56 * over);
    const along = mix(x, y, open) * look;
    const across = mix(y, -x, open) * look;
    const play = over * energy(t) * free * (1 - .52 * open);
    pose(root, { turn: 90 * open });

    for (let i = 0; i < dots.length; i++) {
      const side = i - 1;
      const edge = Math.abs(side);
      const beat = t % 2.05 - .16 * i;
      const hop = play * pulse(beat, .03, .22, .44);
      const bob = play * wave(t, 1.14, -.18 * i);
      const release = click - .11 * edge;
      const leap = (1 - hold) * (pulse(release, 0, .25, .52) + .26 * pulse(release, .55, .7, .87));
      const land = play * pulse(beat, .35, .46, .61) + (1 - hold) * pulse(release, .42, .54, .68);
      const squash = .18 * hold + .22 * land - .16 * hop - .19 * leap;
      const gap = .82 * Math.abs(along) - .94 * hold + 1.16 * leap - .56 * land;
      const lift = (2.58 - edge) * across - 1.36 * side * along * (1 - Math.abs(across)) + (2.1 - edge) * hold
        + .77 * bob - 3.8 * hop - (5.2 - 2 * edge) * leap + 1.1 * land;
      pose(dots[i], { cx: 5 + i * 7, x: 1.32 * along + side * gap, y: lift, sx: 1 + .74 * squash, sy: 1 - squash });
    }
  };
};

export const Menu: Drawing = root => {
  const bars = path(root, "");

  return ({ x, y, over, open, hold, t, click }) => {
    const free = (1 - hold) * (1 - pulse(click, 0, .3, .86));
    const look = free * (1 - .6 * over);
    const play = over * energy(t) * free * (1 - .55 * open);
    const dx = x * look, dy = y * look;

    // The fold travels down the stack. Each strip straightens, then
    // buckles the other way before the strip below it catches up.
    function strip(row: number) {
      const beat = t % 2.24 - .145 * (row + 1);
      const roll = play * (pulse(beat, 0, .22, .46) - .8 * pulse(beat, .46, .68, 1.02));
      const sway = play * wave(t, 1.36, -.2 * row);
      const release = click - .065 * (row + 1);
      const fan = (1 - hold) * (pulse(release, 0, .22, .47) - .55 * pulse(release, .47, .61, .85));
      const crease = 1.86 * hold - 1.9 * fan + 1.2 * roll - .92 * dy;
      const gap = 7 - 1.65 * hold + .84 * fan;
      const cx = 12 + (2 * row * row - .3) * dx + 2.1 * roll + .82 * sway + 1.2 * row * (hold - fan);
      const cy = 12 + row * gap + .5 * crease + 1.6 * dy;
      const w = 8 - 1.35 * hold + .56 * fan + 1.15 * row * dy - .7 * roll - (row + 1) * open * free;
      const slope = .9 * dx + .65 * sway - 1.18 * (roll + hold) + .8 * fan;
      const ripple = 2.55 * roll + .5 * hold - 1.25 * fan;
      return `M${cx - w} ${cy + slope}q${w / 2} ${ripple - crease / 2} ${w} ${-crease - slope}
        q${w / 2} ${crease / 2 - ripple - slope} ${w} ${crease - slope}`;
    }
    set(bars, { d: strip(-1) + strip(0) + strip(1) });
  };
};

export const Settings: Drawing = root => {
  const wheel = path(root, "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915");
  const iris = part(root, "ellipse");

  return ({ near, x, y, over, hold, t, click }) => {
    const crank = (1 - hold) * pulse(click, 0, .31, .72);
    const lock = (1 - hold) * pulse(click, .36, .6, .85);
    const free = (1 - hold) * (1 - pulse(click, 0, .3, .85));
    const play = over * energy(t) * free;
    const look = (1 - .8 * over) * free;
    const beat = t % 2.4;
    const wind = play * (pulse(beat, 0, .18, .34) + .68 * pulse(beat, .47, .68, .81));
    const drive = play * (pulse(beat, .18, .36, .69) + 1.35 * pulse(beat, .68, .86, 1.43));
    const turn = (16 * near + 4 * x - 4 * y) * look - 13 * wind + 18 * drive + 4 * play * wave(t, 1.2);
    pose(wheel, { turn: turn - 20 * hold + 34 * crank - 7 * lock });

    // Pull the cam inward as the iris widens so it clears the gear teeth.
    const orbit = .92 * play - .45 * drive + .35 * wind;
    const r = 3 - .65 * near * look - .47 * wind + .45 * drive + .52 * crank - .65 * lock;
    set(iris, {
      cx: 12 + 1.67 * x * look + orbit * wave(t, 1.6),
      cy: 12 + 1.67 * y * look - orbit * wave(t, 1.6, .25) + 1.38 * hold - .32 * crank + .85 * lock,
      rx: r - .27 * hold, ry: r - 1.25 * hold,
    });
  };
};

export const Hash: Drawing = root => {
  const strings = path(root, "");

  return ({ x, y, over, hold, t, click }) => {
    const free = (1 - hold) * (1 - pulse(click, 0, .23, .92));
    const play = over * energy(t) * free;
    const look = free * (1 - .76 * over);

    function pluck(time: number) {
      return pulse(time, 0, .16, .28) - .65 * pulse(time, .28, .37, .47)
        + .36 * pulse(time, .47, .57, .67) - .16 * pulse(time, .67, .75, .86);
    }
    // Each pair has a small phase offset. Keep the ends pinned while a
    // strum travels across the uprights and then the two cross strings.
    function bend(aim: number, side: number, offset: number) {
      const delay = (side + 1) * .027;
      const bow = aim * look * (2.28 + .4 * aim * side);
      const flick = pluck(t % 2.1 - offset - delay);
      const hum = .78 * wave(t, 1.12, -.7 * offset - delay) * (1 - Math.abs(flick));
      const twang = pluck(click - .17 * offset - delay);
      return 2 * (bow + 1.16 * side * hold + play * (hum + 2.16 * flick) - 2.34 * (1 - hold) * twang);
    }
    set(strings, {
      d: `M4 9q8 ${bend(y, -1, .48)} 16 0 M4 15q8 ${bend(y, 1, .48)} 16 0
          M10 3q${bend(x, -1, 0) - 1} 9 -2 18 M16 3q${bend(x, 1, 0) - 1} 9 -2 18`,
    });
  };
};
