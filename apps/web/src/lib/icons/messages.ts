import { energy, part, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

// The player's pressure lets go faster than some of these gestures unwind.
// Carry that tension into the release so a playing loop can't flash between them.
function release(pressure: number, click: number, peak: number, settle: number) {
  const rise = ramp(click, 0, peak);
  const action = (1 - pressure) * (rise - ramp(click, settle, 1));
  const tension = ramp(pressure, 0, .16) * (ramp(click, 0, .028) - rise);
  const hold = pressure + (1 - pressure) * tension;
  return { hold, action, free: 1 - hold - action };
}

export const Pencil: Drawing = root => {
  const ink = path(root, "");
  const pencil = path(root, "");
  const curve = (s: number) => 16.2 * s * (1 - s) * (2 * s - 1);

  return ({ near, x, y, over, hold: pressure, t, click }) => {
    const beat = t % 2.15;
    const { hold, free, action: sign } = release(pressure, click, .14, .69);
    const live = free * over;
    const power = energy(t);
    const dip = live * (ramp(beat, 0, .14) - ramp(beat, .68, 1.26)) + sign;
    const doodle = ramp(beat, .14, .65) - ramp(beat, .86, 1.27);
    const flourish = ramp(click, .055, .52) - ramp(click, .6, .93);
    const stroke = live * doodle + sign * flourish;
    const lift = live * pulse(beat, .65, .93, 1.48) * power + sign * pulse(click, .52, .68, .98);
    const float = live * power * wave(t, 1.075) * (1 - dip);

    // Split the S at each nib position before blending them, so taking
    // over mid-stroke doesn't retrace the curve.
    const dx = (5.2 + 3 * power) * live * doodle + 9.9 * sign * flourish;
    const dy = live * curve(doodle) + sign * curve(flourish);
    set(ink, { d: `M1.6 20.5c${dx / 3} ${-5.4 * stroke} ${2 * dx / 3} ${stroke * (16.2 * stroke - 10.8)} ${dx} ${dy}` });
    pose(ink, { cx: 1.6, cy: 20.5, sx: ramp(stroke, 0, .11) });

    // On the way back, lift clear of the ink instead of tracing it in reverse.
    const look = free * (1 - .8 * over) * (1 - dip);
    const aim = near * free * (1 - dip);
    const airborne = live * (ramp(beat, .65, .85) - ramp(beat, 1.28, 1.48))
      + sign * (ramp(click, .52, .6) - ramp(click, .93, 1));
    const tx = 2 + 2.8 * aim + 1.7 * x * look - .4 * dip + dx + .65 * float + .6 * hold;
    const ty = 22 - 2 * aim + 1.48 * y * look - 1.5 * dip + dy * (1 - airborne) - 3.75 * lift - .55 * float + .7 * hold;
    pose(pencil, {
      cx: 0, cy: 0, x: tx, y: ty,
      turn: -45 - 8 * aim - 5.5 * x * look + 2 * y * look - 21 * stroke + 5 * hold + 8 * lift + 3 * float,
    });

    // Work along the shaft from the tip. It bows under pressure and the
    // eraser lags behind the much sharper turns of the nib.
    const bow = -2.7 * aim + 1.45 * y * look - 3 * hold + 1.65 * float + 2 * lift - .48 * dy;
    const cap = 24.3 - 3.85 * aim - 2 * dip - 4.8 * stroke - 2.5 * hold - 1.7 * lift + .7 * dy;
    const band = cap - 3.09;
    const centre = (band + 5.42) / 2;
    set(pencil, {
      d: `M${cap} 2.82a2.82 2.82 0 0 0 0-5.64H${band}
          Q${centre} ${bow - 2.82} 5.42 -2.82a2 2 0 0 0-.94 .235L.47 -.44a.5 .5 0 0 0 0 .88
          L4.48 2.585a2 2 0 0 0 .94 .235Q${centre} ${bow + 2.82} ${band} 2.82Z M${band} -2.82v5.64`,
    });
  };
};

export const Reply: Drawing = root => {
  const ribbon = path(root, "");

  return ({ near, x, y, over, t, hold: pressure, click }) => {
    const beat = t % 2.1;
    const { hold, free, action: whip } = release(pressure, click, .2, .54);
    const live = over * free * energy(t);
    const wind = live * pulse(beat, 0, .28, .53);
    const dart = live * pulse(beat, .28, .51, .94) + whip * pulse(click, 0, .22, .56);
    const lash = whip * pulse(click, .09, .34, .61);
    const recoil = live * pulse(beat, .55, .81, 1.23) + whip * pulse(click, .33, .57, .88);
    const roll = live * wave(t, 1.05);
    const look = free * (1 - .65 * over);
    const pull = hold + .57 * wind + .42 * recoil;
    const ax = 4 - .8 * near * free + 1.6 * x * look + 3 * pull - 2.35 * dart;
    const ay = 12 + 2.45 * y * look + .78 * roll - 1.5 * pull - .82 * dart;
    const span = 5 - .8 * near * free + 1.55 * dart - .2 * pull;
    const height = 5 + 1.4 * near * free + 1.6 * pull - 1.08 * dart;
    const rake = 1.7 * y * look + .54 * roll - 1.6 * recoil;

    // The return bend tightens into a curl. Let the wave run out to its
    // free end a beat after the arrowhead springs left.
    const curl = (.58 * near * free + .34 * wind + .62 * hold + .32 * recoil) * (1 - .9 * dart);
    const right = 20 + .8 * x * look + 1.25 * pull + 1.45 * dart - 1.65 * recoil;
    const top = 12 - 1.55 * near * free + .8 * y * look + 1.3 * roll - 3.1 * pull + .5 * dart - 2.85 * lash;
    const elbow = right - 4 - curl;
    const end = top + 4 + 1.2 * curl + 3.6 * lash;
    const flex = 1.95 * pull - 1.1 * dart + .6 * roll;
    set(ribbon, {
      d: `M${ax + span - rake} ${ay - height}q${-span / 2 + rake / 2 + flex} ${height / 2} ${rake - span} ${height}
          Q${ax + span / 2 + rake / 2 + flex} ${ay + height / 2} ${ax + span + rake} ${ay + height}
          M${ax} ${ay}C${ax + 4} ${ay - flex + 3 * lash} ${elbow - 3} ${top} ${elbow} ${top}
          A${right - elbow} ${end - top} 0 0 1 ${right} ${end}
          C${right} ${end + 1 + 4 * curl} ${right - 6.8 * curl} ${end + 1.5 + 5.6 * curl} ${right - 6.8 * curl + 1.35 * dart} ${end + 2 - curl + .45 * dart}`,
    });
  };
};

export const Trash2: Drawing = root => {
  const bin = path(root, "");
  const lid = path(root, "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2");

  return ({ near, x, y, over, t, hold: pressure, click, sleep }) => {
    const beat = t % 2.35;
    const { hold, free, action: eat } = release(pressure, click, .16, .66);
    const live = free * over * energy(t);
    const snip = live * (pulse(beat, .06, .23, .37) + pulse(beat, .41, .55, .7));
    const pant = live * wave(t, 1.175);
    const gulp = eat * pulse(click, 0, .17, .4);
    const hop = eat * pulse(click, .17, .4, .64);
    const land = eat * pulse(click, .45, .64, .85);
    const look = free * (1 - .55 * over);
    const sniff = near * free - snip;

    // The lip and handle rock on the right corner. When the jaw closes,
    // the bulge travels through the can, popping it off its feet.
    const tired = sleep * free * (1 - near);
    const rim = 6 + 1.54 * near * free + 3.6 * hold + 1.2 * snip + 2.35 * gulp - 1.8 * hop + 2.6 * land + .38 * pant + 1.2 * tired;
    const base = 22 - 2.8 * hop + .45 * land;
    const angle = (16 * near * free - 5 * y * look - 3 * x * look + 6 * pant) * (1 - snip)
      + 31 * hold + 13 * eat * pulse(click, .55, .74, .97);
    pose(root, { x: .55 * x * look, turn: 4 * x * look - 4 * hop + 2 * land - 2.1 * pant });
    pose(lid, { cx: 19, cy: 6, y: rim - 6, turn: angle });

    const belly = 2.95 * gulp + 2.2 * land + 1.1 * hold - 1.7 * hop - 1.12 * sniff;
    const cx = 12 + 1.26 * x * look - .26 * sniff;
    const cy = 14 + 1.22 * y * look - .96 * sniff + .5 * pant + 1.7 * hold + 1.5 * gulp - 2.3 * hop + 1.4 * land;
    const h = 3 - .92 * near * free - 1.5 * snip - 1.35 * hold - 2.45 * gulp - 1.9 * land - 1.7 * tired;
    const pinch = 2.35 * (gulp + snip + land) + 1.46 * hold;
    const gap = 2 + .49 * pinch;
    set(bin, {
      d: `M19 ${rim}Q${19 + belly} ${cy} 19 ${base - 2}a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2Q${5 - belly} ${cy} 5 ${rim}
          M${cx - gap} ${cy - h}q${pinch} ${h} 0 ${2 * h}M${cx + gap} ${cy - h}q${-pinch} ${h} 0 ${2 * h}`,
    });
  };
};

export const Copy: Drawing = root => {
  const back = path(root, "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2");
  const front = part(root, "g");
  const sheet = path(front, "");
  const print = path(front, "M11.8 11.9h6M11.8 15.5h2.7");

  return ({ near, x, y, over, hold: pressure, t, click }) => {
    const beat = t % 2.25;
    const { hold, free, action: press } = release(pressure, click, .18, .69);
    const live = free * over * energy(t);
    const fan = live * pulse(beat, .02, .27, .6);
    const slip = live * pulse(beat, .27, .59, 1.09);
    const flutter = live * wave(t, 1.125);
    const stamp = press * pulse(click, 0, .22, .46);
    const peel = press * pulse(click, .29, .53, .91);
    const look = free * (1 - .6 * over);
    const spread = .88 * near * free + .48 * fan - 1.54 * slip + .36 * flutter + .83 * peel;
    const stack = .42 * hold + .22 * slip - .58 * stamp;
    // Fan about the two lower left corners. Slide along the diagonal to
    // leave a sliver of space at both ends of the sheet behind.
    pose(root, { x: .9 * x * look, y: .9 * y * look, turn: 4 * x * look - 3 * y * look - 9 * hold });
    pose(back, {
      cx: 4, cy: 16, x: stack + .42 * spread, y: stack + .56 * spread, turn: -9 * spread,
    });
    pose(front, {
      cx: 8, cy: 16, x: -stack + .72 * spread, y: -stack - 1.59 * spread, turn: 8 * spread,
    });

    // Two arcs coincide at rest. The inner one rolls back into a dog-ear.
    const fold = free * (1 - over) * ramp(near, .46, 1) + live * pulse(beat, .09, .42, .78) + hold + .93 * peel;
    const edge = 20 - 4.5 * fold;
    const corner = edge + 1.105;
    const curl = 22 - 8.5 * fold;
    set(sheet, {
      d: `M8 10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2V${edge}C22 ${corner} ${corner} 22 ${edge} 22H10a2 2 0 0 1-2-2Z
          M22 ${edge}C${curl} ${corner} ${corner} ${curl} ${edge} 22`,
    });
    const mark = press * (ramp(click, .1, .35) - ramp(click, .44, .8));
    pose(print, { cx: 12, cy: 14, sx: mark, sy: ramp(mark, 0, .37) });
  };
};

export const Mail: Drawing = root => {
  const envelope = path(root, "");
  const line = path(root, "M9 6h6");

  return ({ near, x, y, over, open, t, hold: pressure, click }) => {
    const beat = t % 2.52;
    const { hold, free, action: deliver } = release(pressure, click, .22, .68);
    const live = free * over * energy(t);
    const peek = over * free * (ramp(beat, .08, .45) - ramp(beat, .91, 1.35));
    const tuck = live * (1 - open) * pulse(beat, .95, 1.52, 2.48);
    const bob = live * wave(t, 1.26);
    const pop = deliver * pulse(click, 0, .27, .63);
    const seal = deliver * (1 - open) * pulse(click, .39, .65, .93);
    const look = free * (1 - .68 * over);
    const lift = open * (1 - .5 * hold) + (1 - open) * (free * (.78 * near + .22 * over) + pop) - tuck;
    const paper = open * (1 - .5 * hold) + (1 - open) * peek;

    // The upper edge first tents into the raised flap, then straightens
    // into the top of the letter as it slides up behind the pocket.
    const seam = 7 + 3.45 * lift + 1.9 * hold + 1.65 * seal;
    const join = seam - 1 - 2.3 * paper;
    const top = seam - 3 - 5.8 * paper - 1.16 * pop - .65 * bob;
    const peak = top - 5.65 * (lift - paper) + 1.42 * y * look * (1 - paper);
    const left = 2 + (3.1 + x * look) * paper;
    const right = 22 - (3.1 - x * look) * paper;
    const cx = 12 + 2.25 * x * look + .54 * bob;
    const point = 13 + 2.15 * lift + 1.44 * y * look + 3.05 * hold + 2.8 * seal - .48 * bob;
    const bottom = 20 + 1.92 * lift - .78 * pop;
    const slope = (point - seam) / 10;
    pose(root, { turn: 3.8 * x * look - 3 * bob + 5 * pop, y: -.5 * pop });
    set(envelope, {
      d: `M2 ${seam}V${bottom - 2}a2 2 0 0 0 2 2H20a2 2 0 0 0 2-2V${seam}
          L${cx + 1} ${point - .27}a2 2 0 0 1-2 0L2 ${seam}v-1L${left} ${join}
          M${left} ${seam + (left - 2) * slope}V${top + 2}a2 2 0 0 1 2-2L${cx} ${peak}L${right - 2} ${top}
          a2 2 0 0 1 2 2V${seam + (22 - right) * slope}M${right} ${join}L22 ${seam - 1}v1`,
    });
    pose(line, { cx: 12, cy: 6, sx: paper, x: .8 * x * look, y: top - 1.6 });
  };
};

export const Check: Drawing = root => {
  const tick = path(root, "");
  const flourish = path(root, "M0 0q1.8-.3 3-2.1");

  return ({ near, x, y, over, t, hold: pressure, click, sleep }) => {
    const beat = t % 2.16;
    // The check often replaces Copy after activation. Lead with a short
    // downstroke even when this drawing never received the press.
    const { hold, free, action: write } = release(pressure, click, .14, .63);
    const live = over * free * energy(t);
    const wind = hold + .61 * live * pulse(beat, 0, .17, .36) + write * pulse(click, 0, .14, .34) + .55 * sleep * free * (1 - near);
    const flick = live * pulse(beat, .17, .4, .78) + write * pulse(click, .12, .36, .61);
    const spring = live * pulse(beat, .44, .69, .99) + write * pulse(click, .37, .59, .88);
    const curl = live * wave(t, 1.08);
    const look = free * (1 - .58 * over);
    const ready = near * free;
    const sx = 4 - 1.16 * ready + x * look + .3 * wind + .6 * flick;
    const sy = 12 - 1.34 * ready - 1.18 * wind + 2.35 * flick + 1.25 * y * look - .68 * curl;
    const heel = 9 + 1.26 * x * look + 1.18 * wind - 1.16 * flick + .65 * curl;
    const low = 17 + 1.74 * ready + 1.46 * wind + 1.45 * flick - 1.65 * spring + .87 * y * look;
    const tx = 20 + .58 * ready + 1.36 * x * look - 3.8 * wind + 1.78 * flick - 1.7 * spring;
    const ty = 6 + 1.95 * y * look + 3.5 * wind - 2.51 * flick + 2.1 * spring + 1.12 * curl;
    const bend = 3.1 * ready - 4.1 * wind - 4.75 * flick + 1.65 * spring + 1.18 * curl;
    set(tick, {
      d: `M${sx} ${sy}Q${(sx + heel) / 2 + .54 * bend} ${(sy + low) / 2} ${heel} ${low}
          Q${(heel + tx) / 2} ${(low + ty) / 2 + bend} ${tx} ${ty}`,
    });
    const trail = write * pulse(click, .22, .42, .67);
    pose(flourish, { cx: 0, cy: 0, sx: trail, x: tx, y: ty });
  };
};
