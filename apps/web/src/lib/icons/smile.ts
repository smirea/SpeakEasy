import { energy, part, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

export const Smile: Drawing = root => {
  part(root, "circle", { cx: 12, cy: 12, r: 10 });
  const eyes = part(root, "path");
  const mouth = part(root, "path");
  let lastClick = 1;
  let cheek = -1;

  return ({ near, x, y, over, open, hold, t, click }) => {
    // Wink toward the press and keep that eye closed as the gaze moves
    // into the picker. Centred taps and keyboard activations take turns.
    if (click < lastClick) cheek = Math.abs(x) > .12 ? Math.sign(x) : -cheek;
    lastClick = click;
    // A fresh press can interrupt the wink. Its release reveals the live gaze.
    const wink = (1 - hold) * ramp(click, .025, .2) * (1 - ramp(click, .66, .97));
    const free = 1 - hold - wink;
    const grin = over * free;
    const curious = ramp(near, 0, .54) * (free - grin);
    const surprise = ramp(near, .44, .84) * (free - grin) * (1 - over);
    const look = free - .68 * grin * (1 - open);

    // Two laughs, then a rest. The eyes lead the jump and the jaw trails it.
    const beat = t % 1.95;
    const first = pulse(beat, .05, .19, .35);
    const second = pulse(beat, .36, .51, .68);
    const play = grin * energy(t) * (1 - .75 * open);
    const lift = play * (first + .78 * second);
    const land = play * (pulse(beat, 0, .06, .13) + .85 * pulse(beat, .27, .35, .44) + .55 * pulse(beat, .6, .69, .84));
    const laugh = play * (pulse(beat, .09, .23, .38) + .85 * pulse(beat, .4, .55, .71));
    const blink = grin * open * ramp(pulse(t % 3.6, 1.55, 1.64, 1.76), .05, .88);
    const happy = grin * (1 - open) * ramp(first + second, .06, .74);

    const breath = grin * wave(t, 1.4);
    const pop = wink * pulse(click, .03, .22, .52);
    const squash = .13 * hold + .085 * land - .04 * lift - .04 * pop;
    pose(root, {
      y: .7 * hold + .55 * land - 1.18 * lift - .48 * pop,
      turn: 3 * x * look + 2.1 * breath + play * (-9 * first + 8 * second) - cheek * (7 * wink + 4 * pop),
      sx: 1 + .65 * squash, sy: 1 - squash,
    });

    // Fold each arc onto itself for a round-capped pill. Pull its ends apart
    // for a laughing eye, or pinch the middle inward on press.
    function eye(side: number) {
      const squint = side === cheek ? wink : 0;
      const shut = happy + blink + squint;
      const cx = 12 + 2.05 * x * look + side * (3 + .15 * (grin + wink));
      const cy = 9.5 + 1.55 * y * look - .64 * curious - .55 * grin + .45 * hold - .5 * wink;
      const width = 1.52 * shut + .27 * squint - .4 * blink;
      const height = .5 * (1 - hold) + .55 * curious + .3 * grin + .45 * wink - .2 * shut - .47 * blink;
      const pinch = side * hold * hold;
      const start = `${cx + pinch - width} ${cy + height - 1.22 * hold}`;
      const end = `${cx + pinch + width} ${cy + height + 1.22 * hold}`;
      return `M${start} Q${cx - 3.55 * pinch} ${cy - 3 * height} ${end}`;
    }
    set(eyes, { d: eye(-1) + eye(1) });

    // Both lips trace the same shallow smile at rest and share their corners
    // as they part. The round O needs vertical tangents at the corners.
    const cx = 12 + x * look + .52 * wink * cheek;
    const cy = 15 + .95 * y * look + .4 * surprise - 1.5 * grin - .45 * hold - .72 * wink - .35 * laugh + .5 * land;
    const width = 4.472 - .91 * curious - 1.3 * surprise + .15 * laugh - 1.36 * hold + .18 * wink;
    const bend = width * (.467 + .533 * surprise + .19 * grin + .14 * wink);
    const left = `${cx - width} ${cy + 1.2 * wink * cheek}`;
    const right = `${cx + width} ${cy - 1.2 * wink * cheek}`;
    const top = cy + 2.667 - 5.72 * surprise - 2.1 * grin - .97 * laugh + .5 * land - 2.34 * wink;
    const bottom = cy + 2.667 + .38 * surprise + (2.93 - .82 * open) * grin + .54 * breath + .64 * laugh - .47 * land + 2.5 * wink;
    set(mouth, { d: `M${left} C${cx - bend} ${top} ${cx + bend} ${top} ${right} C${cx + bend} ${bottom} ${cx - bend} ${bottom} ${left}Z` });
  };
};
