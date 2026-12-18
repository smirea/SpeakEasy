import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing, type Paint } from "./art.ts";

// Bridge the player's pressure decay directly into the release. Otherwise a
// frame of whatever the character was doing before the press can slip through.
function gesture(pressure: number, click: number, peak: number, stay: number, end: number) {
  const lift = ramp(click, .035, peak);
  const hold = pressure + (1 - pressure) * (ramp(click, 0, mix(.09, .025, pressure)) - lift);
  const release = (1 - pressure) * (lift - ramp(click, stay, end));
  return { hold, release, free: 1 - hold - release };
}

export const Bot: Drawing = root => {
  const aerial = part(root, "path");
  const casework = part(root, "rect", { x: 4, width: 16 });
  const ears = part(root, "path");
  const eyes = part(root, "path");

  return ({ near, x, y, over, hold: pressure, t, click }) => {
    const { hold, release: joy, free } = gesture(pressure, click, .21, .48, .88);
    const spring = (1 - hold) * (pulse(click, 0, .22, .43) - .5 * pulse(click, .43, .55, .7) + .2 * pulse(click, .7, .79, .95));
    const look = free * (1 - .65 * over);
    const live = free * over * energy(t);
    const beat = t % 2.3;
    // Two quick fixations. The aerial takes a moment to catch up to the eyes.
    function scan(at: number) {
      return live * (-ramp(at, 0, .17) + 2 * ramp(at, .32, .55) - ramp(at, .8, 1.08));
    }
    const glance = scan(beat);
    const tilt = scan(beat - .11) + .24 * live * wave(t, 1.15);
    const blink = live * pulse(beat, 1.34, 1.44, 1.56);
    const top = 8 + 1.58 * hold - .9 * spring;
    const middle = (top + 20) / 2;
    pose(root, { cy: 14, turn: 5 * x * look + 7 * tilt, y: .9 * y * look + .58 * live * wave(t, 1.15, .25) });
    set(casework, { y: top, height: 20 - top, rx: 2 + joy });

    const bend = 2.2 * x * look + 2.3 * tilt - 1.45 * hold + 2.95 * spring;
    const tip = top - 4 + .96 * hold - .5 * near * free - 1.22 * spring;
    set(aerial, { d: `M12 ${top} Q12 ${top - 2} ${12 + bend} ${tip} l-4 ${.32 * tilt - .93 * spring + .39 * hold}` });
    const flap = 2.3 * hold - 1.9 * joy - .68 * spring;
    set(ears, { d: `M4 ${middle} l-2 ${flap + 1.6 * tilt} M20 ${middle} l2 ${flap - 1.6 * tilt}` });

    const cx = 12 + 2.08 * x * look * (1 - Math.abs(glance)) + 1.98 * glance;
    const cy = middle + 1.75 * y * look - .17 * near * free + .45 * hold;
    const shut = blink + hold;
    const width = 1.45 * shut + 1.55 * joy;
    const height = (free - blink) * (1 + .22 * near);
    function eye(at: number) {
      return `M${at - width} ${cy + height + .65 * joy} L${at} ${cy - 1.15 * joy} L${at + width} ${cy - height + .65 * joy}`;
    }
    set(eyes, { d: eye(cx - 3) + eye(cx + 3) });
  };
};

function portrait(root: SVGGElement, invite: boolean): Paint {
  const shoulders = part(root, "path");
  const head = part(root, "ellipse");
  const eyes = part(root, "path");
  const hand = invite ? path(root, "M19 16v6M16 19h6") : undefined;

  return ({ near, x, y, over, hold: pressure, t, click }) => {
    const beat = t % 2.4;
    const { hold, release: reach, free } = gesture(pressure, click, .26, .43, .84);
    const hop = (1 - hold) * (pulse(click, 0, .22, .48) - .43 * pulse(click, .48, .61, .88));
    const live = over * free * energy(t);
    const look = free * (1 - .65 * over);
    const sway = live * wave(t, 2.4);
    const nod = live * (pulse(beat, 0, .2, .41) + .66 * pulse(beat, .42, .59, .83));
    const turn = x * look;
    const dip = .72 * hold + (hand ? .28 : .64) * nod;
    const blink = hold + live * (hand ? pulse(beat, .79, .89, 1.01) : pulse(beat, .11, .22, .34));
    const cx = hand ? 10 + 1.85 * turn - 1.64 * over * free - .6 * sway - 1.95 * reach + hold
      : 12 + 2.65 * turn + 1.35 * sway - 1.1 * reach;
    const cy = 8 + 1.7 * y * look + 2.25 * dip + .82 * hold - 1.85 * hop + .4 * live * wave(t, 1.2);
    const ry = 5 - .86 * dip;
    set(head, { cx, cy, rx: 5 + .43 * dip, ry });

    const gaze = cx + .74 * turn + (hand ? .63 * (over * free + reach) : .43 * sway);
    const level = cy + .89 * y * look + .55 * dip - .5 * reach;
    set(eyes, {
      d: `M${gaze - 1.78 - .58 * blink} ${level}h${1.16 * blink} M${gaze + 1.78 - .58 * blink} ${level}h${1.16 * blink}`,
      "stroke-width": (1.8 - .45 * blink) * (ramp(near, 0, .56) * free + hold + reach),
    });

    // The shoulders meet the head at the chin, then rise around it in a shrug.
    const shrug = hold + .55 * nod + .55 * (1 - hold) * pulse(click, .32, .55, .9);
    const chin = cy + ry;
    const base = 21 - 1.42 * shrug;
    const left = (hand ? 2 : 4) - 1.32 * shrug + .45 * turn;
    if (!hand) {
      const right = 20 + 1.32 * shrug + .45 * turn;
      const arch = base - .5523 * (base - chin) - 2.25 * shrug;
      const shoulder = chin - 1.65 * shrug;
      const back = `M${left} ${base} C${left} ${arch} ${mix(cx, left, .5523)} ${shoulder} ${cx} ${chin}`;
      set(shoulders, { d: `${back} C${mix(cx, right, .5523)} ${shoulder} ${right} ${arch} ${right} ${base}` });
      return;
    }

    // Stop the shoulder partway round the ellipse to leave room for the hand.
    const span = cx - left;
    const height = base - chin;
    const sweep = .6615 - .14 * near * free - .18 * turn - .28 * hold;
    const wrist = cx + span * sweep;
    const end = base - height * Math.sqrt(1 - sweep * sweep);
    set(shoulders, { d: `M${left} ${base} A${span} ${height} 0 0 1 ${wrist} ${end}` });

    // The hand lifts beside the head and waves twice before dropping to rest.
    const hello = live * (ramp(beat, 0, .23) - ramp(beat, .88, 1.27));
    const wag = hello * wave(t, .48, -.17);
    const waveHeight = 3.35 * over * free + 4.65 * hello + 1.15 * nod + .5 * sway;
    const arc = 4.8 * reach * (1 - reach);
    pose(hand, {
      cx: 19, cy: 19, x: .55 * turn + .95 * over * free + 1.5 * wag + .9 * hold + .65 * reach + .68 * hop + arc,
      y: -1.65 * near * free + 1.05 * y * look - waveHeight - 10.7 * reach - 1.45 * hop + 1.12 * hold,
      turn: 6 * turn + 8 * wag + 1.8 * sway + 10 * hold - 15 * hop + 7 * reach,
    });
  };
}

export const UserRound: Drawing = root => portrait(root, false);
export const UserRoundPlus: Drawing = root => portrait(root, true);

export const MessageSquarePlus: Drawing = root => {
  const bubble = part(root, "path");
  const speech = part(root, "path");

  return ({ x, y, over, hold: pressure, t, click }) => {
    const { hold, release: say, free } = gesture(pressure, click, .2, .52, .88);
    const pop = (1 - hold) * (pulse(click, 0, .21, .46) - .48 * pulse(click, .46, .6, .9));
    const look = free * (1 - .65 * over);
    const beat = t % 2.15;
    const live = free * over * energy(t);
    const dots = free * over * (ramp(beat, 0, .23) - ramp(beat, .89, 1.25));
    function sound(at: number) {
      return live * (pulse(at, .04, .22, .41) + .87 * pulse(at, .43, .61, .83));
    }
    const voice = sound(beat - .15);
    const wag = live * wave(t, 2.15 / 3) * (.33 + .67 * dots);
    const top = 3 + 2.25 * hold - 1.35 * voice - 1.22 * pop;
    const bottom = 19 - 1.42 * hold + .57 * voice + .62 * pop;
    const radius = 2 + 1.65 * voice + 1.35 * hold;
    const tail = 1.8 * x * look + 2.45 * wag + 2.36 * hold + 2.5 * pop;
    const tip = bottom + 2.286 + .75 * y * look - 1.04 * hold - .5 * voice;
    pose(root, { y: .75 * y * look + .36 * wag, turn: 3.75 * x * look - 3.2 * wag - 4 * pop });
    set(bubble, {
      d: `M22 ${bottom - radius} a${radius} ${radius} 0 0 1 ${-radius} ${radius}
          H${6.828 + .73 * tail} a2 2 0 0 0-1.414 .586 L${3.212 + tail} ${tip + .502}
          a.71 .71 0 0 1-1.212-.502 Q2 ${bottom - 1} 2 ${bottom - 4} V${top + radius}
          a${radius} ${radius} 0 0 1 ${radius} ${-radius} H${22 - radius} a${radius} ${radius} 0 0 1 ${radius} ${radius} Z`,
    });

    // Split the cross into three typing dots. On release the stem springs
    // up first and the crossbar stretches to catch it.
    const cx = 12 + 2.55 * x * look;
    const cy = (top + bottom) / 2 + 1.95 * y * look + .58 * wag;
    const stem = 3 * (1 - dots) - .6 * hold + 1.07 * say + .63 * pop;
    const center = cy - 2.4 * sound(beat - .09) - .42 * pop + 1.12 * dots;
    const arm = 3 + .56 * hold + 2.36 * dots + say * (1 + pulse(click, .14, .33, .54));
    const middle = 5.36 * dots;
    const row = cy - .42 * pop + 1.12 * dots;
    set(speech, {
      d: `M${cx} ${center - stem} v${2 * stem}
          M${cx - arm} ${row - 2.4 * sound(beat)} H${cx - middle}
          M${cx + arm} ${row - 2.4 * sound(beat - .18)} H${cx + middle}`,
    });
  };
};

export const SmilePlus: Drawing = root => {
  path(root, "M13.267 2.08a10 10 0 1 0 8.653 8.653");
  const eyes = part(root, "path");
  const mouth = part(root, "path");
  const plus = path(root, "M16 5h6M19 2v6");

  return ({ near, x, y, over, open, hold: pressure, t, click }) => {
    const { hold, release: wink, free } = gesture(pressure, click, .19, .6, .94);
    const kick = (1 - hold) * (pulse(click, 0, .23, .5) - .33 * pulse(click, .5, .65, .92));
    const beat = t % 2.15;
    const picker = open * free;
    const hover = over * free * (1 - open);
    const play = hover * energy(t);
    const float = free * over * wave(t, 2.15 / 2);
    // Converge on the bouncing plus. Once the picker opens, track its choices.
    const catchUp = play * (ramp(beat, .07, .26) - ramp(beat, .72, 1.07));
    const bounce = play * (pulse(beat, 0, .18, .4) + .72 * pulse(beat, .4, .57, .84));
    const stare = .36 * hover + .64 * catchUp;
    const look = free - .87 * hover;
    const blink = free * over * pulse(beat, 1.44, 1.54, 1.65);
    const grin = free * over - catchUp + wink;
    pose(root, {
      turn: 3 * x * look - 5 * catchUp + 2.5 * float - 7 * wink + 4 * hold,
      y: .8 * hold - .45 * kick, sx: 1 + .075 * hold, sy: 1 - .14 * hold,
    });
    pose(plus, {
      cx: 19, cy: 5, x: .65 * x * look + .92 * bounce + .65 * kick + .85 * hold + .92 * wink + .42 * picker,
      y: .86 * y * look - 1.1 * bounce - .4 * float - 1.52 * kick - .21 * hold - .78 * stare - .7 * picker,
      turn: -6 * x * look + 15 * bounce - 6 * float + 13 * hold - 12 * kick,
    });

    function eye(side: number) {
      const squeeze = hold + (side === 1 ? wink : 0);
      const cx = 12 + 1.76 * x * look + 1.45 * stare + side * (3 - 1.23 * stare) - .55 * squeeze;
      const cy = 9.5 + 1.65 * y * look - 1.5 * stare - .55 * grin + .5 * hold;
      const h = .5 + .42 * (near * free - blink) + .42 * wink + .78 * hold + .36 * squeeze - .5 * blink;
      const tip = cx + side * squeeze;
      return `M${tip - 1.1 * blink} ${cy - h} Q${cx - 3.75 * side * squeeze} ${cy} ${tip + 1.1 * blink} ${cy + h}`;
    }
    set(eyes, { d: eye(-1) + eye(1) });

    const cx = 12 + 1.12 * x * look + 1.65 * stare;
    const cy = 15 + 1.14 * y * look - 1.18 * grin - .43 * hold - .65 * bounce;
    const width = 4.472 - 1.91 * catchUp - 1.42 * hold;
    const bend = width * (.467 + .533 * catchUp + .22 * grin);
    const upper = cy + 2.667 - 5.5 * catchUp - 2.44 * grin;
    const lower = cy + 2.667 + 2.74 * grin + .32 * float + .6 * bounce;
    set(mouth, {
      d: `M${cx - width} ${cy + .84 * wink} C${cx - bend} ${upper} ${cx + bend} ${upper} ${cx + width} ${cy - .84 * wink}
          C${cx + bend} ${lower} ${cx - bend} ${lower} ${cx - width} ${cy + .84 * wink}Z`,
    });
  };
};

export const Building2: Drawing = root => {
  const tower = part(root, "path");
  const wings = part(root, "path");
  const windows = part(root, "path");
  const door = part(root, "path");

  return ({ near, x, y, over, hold: pressure, t, click }) => {
    const { hold, release: welcome, free } = gesture(pressure, click, .23, .52, .95);
    const live = free * over * energy(t);
    const look = free * (1 - .68 * over);
    const beat = t % 2.55;
    function rise(at: number) {
      return (1 - hold) * (pulse(at, 0, .19, .41) - .42 * pulse(at, .41, .54, .76));
    }
    const sway = .65 * live * wave(t, 1.275);
    const top = 3 + 1.92 * y * look + 2.75 * hold - 1.5 * rise(click) - 1.27 * live * pulse(beat, .24, .56, .91);
    const left = 10 + (3.25 * x + 1.3 * y) * look + 2.82 * hold - 3.9 * rise(click - .09) - 3.45 * live * pulse(beat, 0, .23, .65) + sway;
    const right = 7 + (-2.4 * x + 1.3 * y) * look + 3.56 * hold - 2.62 * rise(click - .2) - 2.62 * live * pulse(beat, .19, .43, .91) - sway;
    set(tower, { d: `M6 21 V${top + 2} a2 2 0 0 1 2-2 h8 a2 2 0 0 1 2 2 V21` });

    // The slots divide into pairs of lit windows, one floor at a time.
    function floor(level: number, delay: number) {
      const on = free * over * (ramp(beat, delay, delay + .2) - ramp(beat, 1.15 + delay, 1.49 + delay)) + welcome;
      const center = 12 + 1.16 * x * look;
      const row = level + (top - 3) * (level === 8 ? .75 : .5);
      return `M${center - 2} ${row} l${2 - 2 * on} ${-on} M${center + 2} ${row} l${2 * on - 2} ${-on}`;
    }
    set(windows, { d: floor(8, .32) + floor(12, .04) });

    const enter = welcome + free * over * (ramp(beat, .54, .85) - ramp(beat, 1.68, 2.14));
    const gap = 2.83 * enter;
    const width = 2 + .83 * enter + .33 * near * look - .52 * hold;
    const lintel = 18 + .28 * (top - 3) - .32 * enter;
    set(door, { d: `M${12 + width} 21 V${lintel} a${width} 2 0 0 0 ${-2 * width} 0 V21` });
    set(wings, {
      d: `M6 ${left} H4 a2 2 0 0 0-2 2 V19 a2 2 0 0 0 2 2 H${12 - gap}
          M${12 + gap} 21 H20 a2 2 0 0 0 2-2 V${right + 2} a2 2 0 0 0-2-2 H18`,
    });
  };
};
