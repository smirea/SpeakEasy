import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

// Carry the press through the first few frames as the player's pressure drops.
// A second press can take the load back at any point during the stroke.
function spring(pressure: number, click: number, peak: number, stay: number, end: number) {
  const rise = ramp(click, 0, peak);
  const load = pressure + (1 - pressure) * (ramp(click, 0, .12 - .09 * ramp(pressure, 0, .32)) - rise);
  const stroke = (1 - pressure) * (rise - ramp(click, stay, end));
  return { load, stroke, free: 1 - load - stroke };
}

function panel(side: -1 | 1): Drawing {
  return root => {
    const frame = part(root, "rect");
    const divider = path(root, "");
    const latch = path(root, "");
    return ({ near, x, y, over, open, swap, t, hold, click }) => {
      const { load, stroke, free } = spring(hold, click, .24, .31, .73);
      // The latch flips only if the panel changed, including Escape. A
      // click that opens the page picker just gives the divider a tug.
      const facing = side * (1 - 2 * ramp(swap, .13, .87));
      const idle = free * free;
      const look = idle * (1 - .7 * over);
      const beat = t % 2.25;
      const play = idle * over * energy(t) * (1 - .18 * open);
      const tug = play * (pulse(beat, 0, .19, .44) + .6 * pulse(beat, .52, .68, .91));
      const slide = play * (pulse(beat, .1, .32, .64) + .55 * pulse(beat, .6, .79, 1.14));
      const sway = play * wave(t, 1.125);
      const catchUp = (1 - hold) * (pulse(click, .3, .48, .72) - .42 * pulse(click, .72, .82, .98));

      // The top of the divider leads the bottom. A nudge of the latch then
      // pulls its middle taut, with both ends still inside the frame.
      const left = 3 - .65 * near * free - .75 * stroke - .45 * load + .35 * x * look;
      const top = 3 + 1.7 * load - .55 * stroke;
      const seam = 15 + facing * (2.1 * near * (1 - over) * idle + 2 * slide + .46 * sway - 2.35 * stroke + .48 * catchUp)
        + .32 * x * look - 1.23 * open * free;
      const skew = .94 * y * look + facing * (.91 * (slide - tug) + 1.15 * pulse(click, 0, .13, .38) * (1 - hold));
      const bow = 1.7 * load + facing * (1.3 * tug - .56 * stroke - .85 * catchUp);
      set(frame, { x: left, y: top, width: 21 - left + .45 * stroke, height: 24 - 2 * top, rx: 2 + .96 * load });
      set(divider, { d: `M${seam - skew} ${top} Q${seam + bow} 12 ${seam + skew} ${24 - top}` });

      // Fold across the vertical pin. The tips never point down like a tick.
      const reach = facing * (1.5 + .21 * tug - .16 * load + .27 * stroke);
      const span = 3 + .86 * near * look + .44 * slide - .46 * load - .4 * stroke;
      const cx = (left + seam + .5 * bow) / 2 + .36 * x * look + facing * (.5 * free * (1 - near) + .38 * tug + .55 * load);
      const cy = 12 + 2.15 * y * look + .85 * sway + .84 * load - .9 * catchUp;
      const turn = facing * (16 * load + 12 * y * look - 9 * catchUp);
      set(latch, { d: `M${cx - reach} ${cy - span}l${2 * reach} ${span}l${-2 * reach} ${span}` });
      pose(latch, { cx, cy, turn });
    };
  };
}

export const PanelRightOpen: Drawing = panel(-1);
export const PanelRightClose: Drawing = panel(1);

export const ChevronRight: Drawing = root => {
  const dart = path(root, "");
  return ({ near, x, y, over, open, t, hold, click }) => {
    const { load, stroke, free } = spring(hold, click, .22, .29, .64);
    const look = free * (1 - .72 * over);
    const beat = t % 1.98;
    const play = over * free * energy(t) * (1 - .24 * open);
    const step = play * (pulse(beat, .04, .2, .43) + .66 * pulse(beat, .44, .58, .88));
    const sweep = play * (pulse(beat, .15, .31, .58) + .65 * pulse(beat, .54, .69, 1.03));
    const float = play * wave(t, .99);
    const recoil = (1 - hold) * (pulse(click, .31, .51, .71) - .42 * pulse(click, .71, .8, .97));
    const lag = (1 - hold) * (pulse(click, .06, .21, .36) - .72 * pulse(click, .36, .48, .63));
    const tip = 15 + (1.63 * near + 1.55 * x) * look + 2.8 * step + .53 * float - 2.42 * load + 5.1 * stroke - 1.8 * recoil;
    const tail = 9 + (1.3 * x - 1.38 * near) * look + 2.64 * sweep - .55 * float - 2.1 * load + 2.85 * stroke - 1.45 * (recoil + lag);
    const height = 6 - .8 * near * look + .63 * sweep - step + .84 * load - 1.45 * stroke + 1.12 * recoil;
    const lean = y * look;
    const cy = 12 + 1.52 * lean;
    const bend = (tip + tail) / 2 + 1.45 * (sweep - step) - .42 * load + 1.25 * stroke - 1.2 * recoil;
    set(dart, { d: `M${tail + 2 * lean} ${cy - height}
      Q${bend + lean} ${cy - height / 2} ${tip} ${cy + 1.1 * lean}
      Q${bend - lean} ${cy + height / 2} ${tail - 2 * lean} ${cy + height}` });
  };
};

export const ChevronDown: Drawing = root => {
  const hinge = path(root, "");
  return ({ near, x, y, over, open, t, hold, click }) => {
    const { load, stroke, free } = spring(hold, click, .25, .32, .72);
    const look = free * (1 - .67 * over);
    const beat = t % 2.32;
    const play = over * free * energy(t) * (1 - .42 * open);
    const nod = play * (pulse(beat, 0, .23, .52) + .6 * pulse(beat, .6, .78, 1.06));
    const follow = play * (pulse(beat, .11, .36, .69) + .6 * pulse(beat, .71, .91, 1.24));
    const drift = play * wave(t, 1.16);
    const settle = (1 - hold) * (pulse(click, .32, .53, .71) - .42 * pulse(click, .71, .81, .98));

    // Roll the hinge onto one end as the menu flips. At the halfway point
    // the joint stays visible even at the version picker's 13px size.
    const flip = ramp(open, .08, .92);
    const face = 1 - 2 * flip;
    const roll = 1 - face * face;
    const tip = 15 + 1.64 * near * look + 3.1 * nod + .64 * drift + 1.12 * load + 3.8 * stroke - 1.6 * settle + roll;
    const tail = 9 - 1.25 * near * look + 2.75 * follow - .42 * drift - 1.2 * load + 1.6 * stroke - .9 * settle;
    const span = 6 - .9 * near * look + .85 * follow - 1.1 * nod + 1.45 * load - 1.4 * stroke + .88 * settle - 1.65 * roll;
    const bend = (tip + tail) / 2 + 1.36 * (follow - nod) + .2 * load - 1.58 * stroke + settle;
    const cx = 12 + 1.5 * x * look * face, cy = 1.72 * y * look * face;
    const pitch = 2 * x * look * face + 1.32 * roll;
    set(hinge, { d: `M${cx - span} ${tail + cy + pitch}
      Q${cx - span / 2} ${bend + cy + pitch / 2} ${cx + x * look * face} ${tip + cy}
      Q${cx + span / 2} ${bend + cy - pitch / 2} ${cx + span} ${tail + cy - pitch}` });
    pose(hinge, { turn: -180 * flip });
  };
};

export const ChevronsUpDown: Drawing = root => {
  const pair = path(root, "");
  return ({ near, x, y, over, open, t, hold, click }) => {
    const { load, stroke, free } = spring(hold, click, .26, .3, .67);
    const look = free * (1 - .63 * over);
    const play = over * free * energy(t) * (1 - .32 * open);
    const beat = t % 2.26;
    const rock = play * wave(t, 1.13);
    const bounce = (1 - hold) * (pulse(click, .34, .54, .72) - .37 * pulse(click, .72, .82, .99));

    // One chevron calls, the other answers. On release they pass on
    // opposite sides of the centre, their loose ends trailing the tips.
    function chevron(side: number) {
      const phase = beat - (side + 1) * .215;
      const hop = play * pulse(phase, 0, .22, .59);
      const kick = play * pulse(phase, .12, .35, .72);
      const drift = side * (-3.25 * stroke + 1.65 * bounce + .61 * rock);
      const cx = 12 + 1.63 * x * look + drift;
      const cy = 12 + 1.36 * y * look;
      const tip = cy + side * (8 + 1.3 * near * look + 1.4 * hop - 1.86 * load + 1.26 * stroke - bounce + .63 * open * free);
      const base = cy + side * (3 - .26 * near * look + 1.86 * kick - 1.25 * load + 1.42 * stroke - .67 * bounce + 1.3 * open * free);
      const width = 5 - .98 * near * look + .65 * kick - .85 * hop - .33 * load - .42 * stroke;
      const lean = 1.08 * x * look + .32 * drift;
      const bend = (base + tip) / 2 + side * (.17 * load - .55 * stroke + kick - hop);
      return `M${cx - width} ${base + side * lean}Q${cx - width / 2} ${bend} ${cx + lean} ${tip}
        Q${cx + width / 2} ${bend} ${cx + width} ${base - side * lean}`;
    }
    set(pair, { d: chevron(-1) + chevron(1) });
  };
};

function corners(side: -1 | 1): Drawing {
  return root => {
    const shafts = path(root, "");
    const heads = path(root, "");
    return ({ near, x, y, over, open, swap, t, hold, click }) => {
      const { load, stroke, free } = spring(hold, click, .24, .34, .68);
      const look = free * (1 - .64 * over);
      const along = (x - y) * .5 * look;
      const across = (x + y) * .5 * look;
      const play = over * free * energy(t) * (1 - .32 * open);
      const beat = t % 2.28;
      const pull = near * look;
      const rebound = (1 - hold) * (pulse(click, .36, .54, .73) - .42 * pulse(click, .73, .83, .98));

      // Slide one folding arrowhead per shaft. Reversing the switch
      // mid-slide keeps the two corners pointing in the same direction.
      const facing = side * (1 - 2 * ramp(swap, .12, .88));
      function arrow(end: number) {
        const phase = end > 0 ? beat : beat - (.155 + .085 * facing);
        const wind = play * pulse(phase, 0, .18, .38);
        const snap = play * (pulse(phase, .17, .37, .74) + .56 * pulse(phase, .8, .96, 1.28));
        const swing = play * wave(t, 1.14, end * .09);
        const stretch = facing * (pull + 1.17 * snap - 1.47 * wind + .46 * swing) + side * (-1.45 * stroke + rebound);
        const inner = 2 + (stretch > 0 ? 1.48 : .36) * stretch + .64 * end * along + .35 * load;
        const outer = 9 + (stretch > 0 ? .84 : 1.55) * stretch + .96 * end * along - .28 * load;
        const center = 12 + 1.46 * across;
        const middle = end * (inner + outer) / 2;
        const flex = 2.25 * across + end * (wind - snap + 1.74 * load - 1.52 * stroke + rebound);
        const radius = mix(inner, outer, (facing + 1) / 2);
        const reach = Math.min(6 - 1.65 * load + .42 * stroke, 1.75 * radius + 2.5);
        const bend = 1.3 * wind - 1.45 * snap + .83 * pull - rebound + .78 * load;
        const tilt = 1.2 * end * across + .34 * swing;
        const tip = radius * end;
        const back = tip - end * facing * (reach - bend) / 2;
        const wing = (reach + bend) * (.31 + .19 * Math.abs(facing));
        return {
          shaft: `M${center + end * inner} ${center - end * inner} Q${center + middle + flex} ${center - middle + flex} ${center + end * outer} ${center - end * outer}`,
          heads: `M${center + back - wing - tilt} ${center - back - wing}L${center + tip} ${center - tip}L${center + back + wing} ${center - back + wing - tilt}`,
        };
      }
      const a = arrow(1), b = arrow(-1);
      set(shafts, { d: a.shaft + b.shaft });
      set(heads, { d: a.heads + b.heads });
    };
  };
}

export const Maximize2: Drawing = corners(1);
export const Minimize2: Drawing = corners(-1);
