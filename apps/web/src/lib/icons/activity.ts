import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

export const CheckCircle2: Drawing = root => {
  const seal = path(root, "");
  const ink = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const stamp = (1 - hold) * pulse(click, 0, .17, .4);
    const sign = (1 - hold) * pulse(click, .12, .38, .67);
    const echo = (1 - hold) * pulse(click, .43, .63, .93);
    const free = (1 - hold) * (1 - pulse(click, 0, .24, .86));
    const look = free * (1 - .74 * over);
    const live = free * over * energy(t);
    const beat = t % 2.12;
    const dip = stamp + live * pulse(beat, 0, .19, .4);
    const flick = sign + live * pulse(beat, .17, .43, .76);
    const rock = live * wave(t, 1.06);

    // Eight shallow arcs make a circle. Draw their joins inward and tighten
    // each arc to crimp the edge of the seal after the nib strikes.
    const crimp = free * (.72 * near + .16 * over + .12 * open) + .16 * flick + .78 * sign + .35 * echo - .28 * dip;
    const r = 10 - 1.15 * crimp, d = r * Math.SQRT1_2;
    // Stay above the half-chord even at the tightest part of the bounce.
    const bend = r * (.394 + .606 * (1 - crimp) ** 2);
    const a = `A${bend} ${bend} 0 0 1`;
    set(seal, {
      d: `M12 ${12 - r}${a} ${12 + d} ${12 - d}${a} ${12 + r} 12${a} ${12 + d} ${12 + d}${a} 12 ${12 + r}
          ${a} ${12 - d} ${12 + d}${a} ${12 - r} 12${a} ${12 - d} ${12 - d}${a} 12 ${12 - r}Z`,
    });
    pose(seal, { turn: 11 * x * look + 7 * rock - 10 * dip + 16 * flick - 5 * echo });
    const press = hold + .58 * dip - .31 * flick + .18 * echo;
    pose(root, { x: .62 * x * look, y: .62 * y * look + press, sx: 1 + .08 * press, sy: 1 - .16 * press });

    const dx = 1.7 * x * look, dy = 1.7 * y * look;
    const ready = near * free;
    const heel = 10.5 + dx + .64 * hold + .8 * dip - .69 * flick + .48 * rock;
    const low = 14.5 + dy + 1.21 * ready + 1.85 * hold + .72 * dip - .76 * echo;
    const left = 8 + dx - .38 * ready + .62 * hold - .8 * sign - .52 * echo;
    const start = 12 + dy - .8 * ready - .36 * dip + .52 * flick + .7 * hold;
    const tip = 16 + dx - .52 * ready - .48 * hold - 1.2 * dip + .92 * flick - .72 * sign;
    const high = 9 + dy + .62 * ready + 1.6 * hold + 1.6 * dip - 1.17 * flick + .6 * rock + 1.2 * echo;
    const flex = 1.45 * ready + 2 * hold - 2.35 * flick - 1.35 * dip + .63 * rock;
    set(ink, {
      d: `M${left} ${start}Q${(left + heel) / 2 - .36 * flex} ${(start + low) / 2} ${heel} ${low}
          Q${(heel + tip) / 2} ${(low + high) / 2 + flex} ${tip} ${high}`,
    });
  };
};

export const CirclePause: Drawing = root => {
  const rim = part(root, "ellipse", { cx: 12, cy: 12 });
  const bars = path(root, "");

  return ({ near, x, y, over, open, hold, t, click }) => {
    const spring = (1 - hold) * pulse(click, 0, .23, .48);
    const nod = (1 - hold) * pulse(click, .27, .51, .82);
    const free = (1 - hold) * (1 - pulse(click, 0, .3, .95));
    const look = free * (1 - .51 * over);
    const live = over * free;
    const breath = live * energy(t) * wave(t, 1.22);
    const beat = t % 2.44;
    const squash = hold - .56 * spring + .43 * nod + .26 * breath - .24 * near * free;
    set(rim, { rx: 10 + 1.09 * squash, ry: 10 - 1.72 * squash });
    pose(root, { x: .65 * x * look, y: .66 * y * look + squash, turn: 6 * x * look + 3.5 * breath - 6 * spring + 4 * nod });

    // The bars fold into eyelids. One follows the other on the second blink.
    function lid(side: number) {
      const delay = .065 * (side + 1);
      const blink = pulse(beat, .06, .19, .36) + pulse(beat - delay, .43, .56, .77);
      const close = mix(.78 * live * ramp(blink, .08, .87), 1 - hold, ramp(pulse(click - delay, .28, .43, .62), .12, .85));
      const spread = 2 + .61 * near * free + .89 * hold + .5 * spring + (1.23 - .35 * near * free) * close;
      const cx = 12 + side * spread + 1.92 * x * look + .54 * breath;
      const cy = 12 + 1.87 * y * look + 1.5 * hold - .9 * spring + .66 * nod + .53 * breath;
      const h = (3 + .79 * near * free - .75 * open * free - .54 * breath + 1.82 * spring - 1.16 * hold) * (1 - close);
      const w = 1.48 * close;
      const bow = side * (1.18 * near * free - 2.22 * hold + .65 * breath);
      return `M${cx - w} ${cy - h}Q${cx + bow * (1 - close)} ${cy - 2.46 * close} ${cx + w} ${cy + h}`;
    }
    set(bars, { d: lid(-1) + lid(1) });
  };
};

export const RefreshCw: Drawing = root => {
  const upper = path(root, "");
  const lower = path(root, "", { transform: "rotate(180 12 12)" });

  return ({ near, x, y, over, open, hold, t, click }) => {
    const throwOut = (1 - hold) * pulse(click, 0, .29, .76);
    const catchUp = (1 - hold) * pulse(click, .24, .51, .83);
    const brake = (1 - hold) * pulse(click, .55, .75, 1);
    const free = (1 - hold) * (1 - pulse(click, 0, .3, .94));
    const look = free * (1 - .77 * over);
    const live = free * over * energy(t);
    const beat = t % 2.18;
    const wind = live * (pulse(beat, 0, .24, .46) + open * pulse(beat, .93, 1.14, 1.36));
    const skip = live * (pulse(beat, .24, .53, 1.14) + open * pulse(beat, 1.14, 1.43, 2.04));
    const drift = live * wave(t, 1.09);
    const load = hold + .72 * wind + .4 * brake + .44 * near * look;
    const spin = skip + throwOut;
    // An automatic retry advances a half-turn at a time. The two arrow
    // heads exchange places, so each step comes to rest at the same angle.
    const ratchet = 180 * (ramp(beat, .24, .78) + ramp(beat, 1.14, 1.68));
    pose(root, {
      x: .85 * x * look, y: .85 * y * look,
      turn: mix(-24 * load + 39 * skip, ratchet, open) + 5 * (x - y) * look + 7 * drift + 63 * throwOut * (1 + hold) + 18 * catchUp,
    });

    // Reel the tails into the hub, then let the points fly out ahead of
    // them. Keep a gap between each point and the other arrow's tail.
    function arrow(side: number) {
      const dx = side * x * look, dy = side * y * look;
      const curl = load + .27 * drift + .22 * spin - .56 * catchUp;
      const start = 3 + 2.45 * curl + 1.32 * dx;
      const low = 12 - .53 * load - 2.65 * spin - .42 * drift + .6 * dy;
      const high = 3 + 1.42 * load - .75 * spin + .8 * dy;
      const end = 21 - 1.51 * load + .7 * spin + .7 * dx;
      const tip = 8 - .56 * load + 2.55 * spin + .48 * drift + .6 * dy;
      const wing = 5 - 1.15 * load + .87 * spin;
      const bend = 1.15 * load - 1.04 * spin;
      set(side > 0 ? upper : lower, {
        d: `M${start} ${low}A${12 - start} ${low - high} 0 0 1 12 ${high}
            A9.75 9.75 0 0 1 ${end - 2.26} ${tip - 2.26}L${end} ${tip}
            m${-bend} ${-wing}l${bend} ${wing}l${-wing} ${bend}`,
      });
    }
    arrow(1);
    arrow(-1);
  };
};

// The two sides of the play outline pull apart at the middle of the slopes.
// Their cut edges curl in from both ends to become the insides of the bars.
function transport(showBars: boolean): Drawing {
  return root => {
    const halves = path(root, "");

    return ({ near, x, y, over, open, sleep, hold, swap, t, click }) => {
      // The button disables while waiting for the agent. Keep both drawings
      // in the same folded position across a swap, even partway into release.
      const latch = mix(ramp(click, 0, .12), ramp(click, 0, .027), ramp(hold, 0, .16));
      const unlock = ramp(click, .13, .48);
      // A remote change starts at the previous silhouette. After our own
      // request, keep the latch shut until the new shape has taken over.
      const base = mix(Number(showBars), Number(!showBars), swap);
      const fold = hold + (1 - hold) * Math.max(latch - unlock, ramp(open * sleep, 0, .12));
      const bars = mix(base, .44, fold);
      const spread = ramp(bars, 0, .33);
      const close = ramp(bars, .12, .44);
      const pop = (1 - hold) * pulse(click, 0, .22, .48);
      const snap = (1 - fold) * pulse(click, .19, .43, .7);
      const echo = (1 - fold) * pulse(click, .43, .65, .94);
      const free = (1 - fold) * (1 - pulse(click, .05, .35, .87));
      const look = free * (1 - .72 * over);
      const live = free * over * energy(t);
      const ready = near * free;
      const dx = x * look, dy = y * look;
      pose(root, { y: .9 * hold - .6 * pop, sx: 1 - .1 * hold, sy: 1 - .21 * hold + .07 * pop });

      // The point leads a pair of little forward leaps. The back of the
      // triangle bows under tension, then billows as the point slows down.
      const beat = t % 2.18;
      const pull = live * (pulse(beat, 0, .18, .37) + .66 * pulse(beat, .52, .67, .83));
      const leap = live * (pulse(beat, .18, .38, .68) + .76 * pulse(beat, .67, .86, 1.29));
      const sail = live * wave(t, 1.09);
      const back = 5 + .76 * dx - 1.35 * pull + 2.12 * leap + .71 * sail - hold + 1.8 * echo;
      const h = 7 - 1.22 * ready + 1.94 * pull - .9 * leap + .71 * sail + .94 * echo + .68 * open * free;
      const nose = 20.006 + 2.56 * dx - 2.54 * pull + 2.21 * leap + .7 * sail - 1.61 * hold + 2.4 * snap - 1.63 * echo;
      const aim = 3.35 * dy - 1.28 * leap + .94 * sail - 1.25 * snap + .87 * echo;
      const billow = 2.02 * ready - 4.5 * pull - 5.2 * leap + 1.63 * sail + 2.26 * hold - 4.3 * snap + 2.8 * echo;

      // The pause bars answer one another like two bouncing level meters.
      function half(side: number) {
        const offset = (side + 1) * .115;
        const jump = .64 * live * pulse(beat - offset, .03, .27, .65);
        const land = .64 * live * pulse(beat - offset, .38, .62, .97);
        const hum = live * wave(t, 1.09, -.24 * side);
        const step = (snap - echo) * side;
        const level = 12 + 1.68 * dy + .83 * side * dx - 2.34 * jump + 1.75 * land + hum + 1.52 * step;
        const height = 8 - 1.62 * ready + 1.14 * jump - 1.43 * land + .54 * hum + .76 * step - .65 * open * free;
        const gap = 2 + 1.24 * ready + .68 * jump - .63 * land + 1.54 * pop + 1.34 * snap - .54 * echo;
        const center = 12 + 1.82 * dx;
        const outside = center + side * (gap + 5);
        const bow = side * (1.17 * ready - 2.5 * jump + .87 * land - 1.83 * hold + 1.69 * pop);

        const left = side < 0;
        const outer = mix(left ? back : nose + .994, outside, bars);
        const corner = mix(left ? back + 3.008 : nose, outside - side, bars);
        const cy = mix(left ? 12 : 12 + aim, level, bars);
        const flat = mix(left ? h : 0, height, bars);
        const tall = mix((left ? h : 0) + 1.728, height + 1, bars);
        const bend = mix(left ? billow : 0, bow, bars);
        const inner = mix((back + 3.008 + nose) / 2, center, bars) + side * gap * spread;
        const iy = mix(12 + aim / 2, level, bars);
        const rise = mix(h / 2 + 1.728, height + 1, bars);
        const cut = (rise - spread) * (1 - close);
        const round = 2 - bars;
        const sweep = left ? 0 : 1;
        return `M${inner} ${iy - cut}V${iy - rise + spread}a${spread} ${spread} 0 0 ${sweep} ${side * spread} ${-spread}
          L${corner} ${cy - tall}A${round} ${round} 0 0 ${sweep} ${outer} ${cy - flat}
          Q${outer + bend} ${cy} ${outer} ${cy + flat}A${round} ${round} 0 0 ${sweep} ${corner} ${cy + tall}
          L${inner + side * spread} ${iy + rise}a${spread} ${spread} 0 0 ${sweep} ${-side * spread} ${-spread}V${iy + cut}`;
      }
      set(halves, { d: half(-1) + half(1) });
    };
  };
}

export const Pause: Drawing = transport(true);
export const Play: Drawing = transport(false);

export const LoaderCircle: Drawing = root => {
  const trail = path(root, "");
  const head = part(root, "circle", { fill: "currentColor" });

  return ({ near, x, y, over, open, hold, t, click }) => {
    // Busy advances the clock even on a disabled control. The tail catches
    // the head on the slow half of its orbit, then streams out behind it.
    const lap = 1.22;
    const chase = .5 - .5 * wave(t, lap, .25);
    const dart = (1 - hold) * pulse(click, 0, .26, .68);
    const tug = (1 - hold) * pulse(click, .27, .51, .85);
    const settle = (1 - hold) * pulse(click, .54, .75, 1);
    const free = (1 - hold) * (1 - pulse(click, 0, .31, .86));
    const look = free * (1 - .65 * over);
    const live = free * over * energy(t);
    const skip = live * pulse(t % (2 * lap), .14, .39, .92);
    const aim = near * look;
    const sweep = mix(288 - 86 * chase, 304, hold * hold) - 16 * aim - 9 * skip + 7 * dart - 8 * tug + 9 * settle;
    const angle = sweep * Math.PI / 180;
    const r = 9 - 1.32 * hold + .49 * dart - .66 * tug;
    const curl = .82 * chase + 2.35 * aim + 1.54 * skip + 3.37 * hold + 2.12 * tug;
    const cx = 12 + r * Math.cos(angle), cy = 12 + r * Math.sin(angle);
    pose(root, {
      x: 1.26 * x * look, y: 1.26 * y * look,
      turn: 360 * ((t % lap) / lap) + 78 * chase + 17 * aim + 9 * (x - y) * look + 31 * skip
        - 31 * hold + 47 * dart + 22 * tug - 9 * settle + 12 * open * free,
    });
    // The still uses one arc. In motion its trailing quarter pulls inward
    // independently, meeting the rest of the orbit at a horizontal tangent.
    const tail = t || curl ? `A${r - curl} ${r} 0 0 1 12 ${12 + r}` : "";
    set(trail, { d: `M${12 + r - curl} 12${tail}A${r} ${r} 0 ${sweep > 270 ? 1 : 0} 1 ${cx} ${cy}` });
    set(head, { cx, cy, r: .42 * ramp(t, 0, .19) + .3 * chase + .26 * aim + .3 * skip + .28 * dart + .36 * hold });
  };
};
