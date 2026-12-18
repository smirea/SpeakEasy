import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

function clapper(root: SVGGElement) {
  const tongue = path(root, "M10.268 21a2 2 0 0 0 3.464 0");
  return (rim: number, offset: number, tuck: number) => {
    pose(tongue, { x: offset, y: rim - 17 - tuck, cy: 21, turn: -6.5 * offset });
  };
}

export const Bell: Drawing = root => {
  const shell = part(root, "path");
  const strike = clapper(root);
  const echo = part(root, "path");

  return ({ near, x, y, over, hold, t, click }) => {
    const peal = (1 - hold) * (ramp(click, 0, .16) - ramp(click, .54, .97));
    const free = 1 - hold - peal;
    const look = free * (1 - .74 * over);
    const ring = free * over * energy(t);
    const beat = t % 2.4;
    const strength = .25 + .75 * pulse(beat, 0, .18, 1.35);
    const swing = ring * strength * wave(t, .8);
    const lag = ring * strength * wave(t, .8, -.18);

    // The crown stays hung. The clapper is still travelling when the skirt reverses.
    const throwBell = peal * (1 - 1.76 * ramp(click, .18, .46) + 1.24 * ramp(click, .47, .73));
    const trail = peal * (-1 + 1.8 * ramp(click, .15, .36) - 1.32 * ramp(click, .39, .63));
    const tilt = 10 * x * look + 12 * swing - 13 * hold + 16 * throwBell;
    const offset = -2.6 * x * look + 3.6 * (lag - swing) + 3.4 * hold + 3.95 * trail;
    const flare = near * look - .56 * y * look + .72 * Math.abs(swing) - 1.65 * hold + .85 * peal;
    const rim = 17 - 1.25 * near * look + .82 * y * look - 2.4 * hold - .65 * peal;
    const bow = 1.7 * near * look + .85 * ring - 2.2 * hold + 1.5 * peal;
    pose(root, { cy: 2, y: .84 * y * look + 1.5 * hold - .45 * peal, turn: -tilt });
    set(shell, {
      d: `M${3.262 - flare} ${rim - 1.674}a1 1 0 0 0 .738 1.674Q12 ${rim + bow} ${20 + flare} ${rim}
        a1 1 0 0 0 .74-1.673C${19.41 + flare} ${rim - 3.044} 18 12.499 18 8A6 6 0 0 0 6 8
        C6 12.499 ${4.589 - flare} ${rim - 3.044} ${3.262 - flare} ${rim - 1.674}Z`,
    });
    strike(rim + .5 * bow, offset, -.65 * hold - .3 * swing);

    // Each knock sends a short arc out from the side that was struck.
    const sound = ring * (pulse(beat, .19, .34, .55) - .8 * pulse(beat, .59, .74, .95))
      + peal * (pulse(click, .16, .32, .48) - .8 * pulse(click, .48, .63, .82));
    const side = Math.sign(sound);
    const reach = Math.abs(sound);
    const edge = 12 + side * (9 + .7 * reach);
    set(echo, { d: `M${edge} ${8 - 2.8 * reach}q${1.9 * sound} ${2.8 * reach} 0 ${5.6 * reach}`, "stroke-width": 1.8 * reach });
  };
};

export const BellOff: Drawing = root => {
  const shell = part(root, "path");
  const strike = clapper(root);
  const slash = part(root, "path");

  return ({ near, x, y, over, hold, t, click }) => {
    const hush = (1 - hold) * (ramp(click, 0, .18) - ramp(click, .55, .97));
    const free = 1 - hold - hush;
    const look = free * (1 - .65 * over);
    const beat = t % 2.15;
    const live = over * free * energy(t);
    const catchBell = live * (pulse(beat, .01, .24, .58) + .5 * pulse(beat, .59, .71, .98));
    const drift = live * wave(t, 2.15);
    const stop = hush * (1 - 1.48 * ramp(click, .19, .44) + .72 * ramp(click, .46, .68));
    const tilt = 7 * x * look + 2.7 * drift + 10 * catchBell - 10 * hold + 10 * stop;
    const dent = .8 * near * look + 2.6 * catchBell - 1.4 * hold + 2.7 * stop;
    const rim = 17 - 1.45 * near * look + 1.2 * y * look - 1.1 * catchBell - 2.9 * hold + .55 * hush;
    const lip = 4 - near * look - .45 * drift + 1.6 * hold + .7 * stop;
    pose(root, { cy: 2, turn: -tilt, y: .84 * y * look + 1.45 * hold });

    // The mute stroke pins the shoulder and the lip. Bow it between the two
    // contacts as it catches the bell, then let the free end flick back.
    const pull = 1.65 * near * look + .55 * drift + 2.85 * hold + .85 * hush;
    const joint = rim - dent;
    const curve = dent ? `L6.258 6.258Q${11 - 1.8 * dent} 11 ${joint} ${rim}` : "";
    set(slash, { d: `M${2 + pull} ${2 + pull}${curve}L${22 - pull - .45 * dent} ${22 - pull + .5 * dent}` });
    set(shell, {
      d: `M${joint} ${rim}H${lip}a1 1 0 0 1-.74-1.673C4.59 ${rim - 3.044} 6 12.499 6 8a6 6 0 0 1 .258-1.742
        M8.668 3.01A6 6 0 0 1 18 8C18 10.687 ${18.77 + .6 * dent} ${12.653 + .4 * y * look} ${19.707 + .65 * dent} ${14.05 + y * look - 1.85 * hold - .6 * catchBell}`,
    });
    const knock = live * pulse(beat, .14, .37, .74) + hush * pulse(click, .14, .33, .57);
    const offset = (-1.65 * near - 1.65 * x + .78 * y) * look - .9 * drift - 3.5 * knock - 2 * hold - .9 * stop;
    strike(rim, offset, .14 * catchBell + .18 * hush);
  };
};

export const Camera: Drawing = root => {
  const body = part(root, "path");
  const button = part(root, "path");
  const lens = part(root, "circle");
  const flash = path(root, "M17.65 2.1V-.2M19.75 3.7l1.5-1.6M15.45 1.5l-1.35-1.8");

  return ({ near, x, y, over, hold, t, click }) => {
    const snap = (1 - hold) * (ramp(click, 0, .12) - ramp(click, .45, .89));
    const shut = snap * (1 - ramp(click, .2, .36));
    const flare = (1 - hold) * pulse(click, .065, .235, .46);
    const kick = snap * (pulse(click, .09, .3, .51) - .68 * pulse(click, .51, .65, .9));
    const free = 1 - hold - snap;
    const aim = free * (1 - .45 * over);
    const live = over * free * energy(t);
    const beat = t % 2.35;
    const hunt = live * (pulse(beat, 0, .2, .44) - .66 * pulse(beat, .41, .53, .7) + .8 * pulse(beat, .67, .85, 1.21));
    const pan = live * wave(t, 2.35);
    const dx = 2.55 * x * aim + 1.12 * pan;
    const dy = 1.55 * y * aim - .4 * near * free + .3 * hold - .22 * kick;

    // The shutter sinks into the shoulder as the viewfinder folds down.
    const h = 1 + .36 * near * free - .59 * hold + .14 * hunt;
    const shoulder = 5.997 + .58 * dx;
    const bottom = 20 + .7 * near * free - .8 * hold;
    pose(root, { y: .7 * y * aim + 1.3 * hold + 1.85 * flare - .8 * kick, turn: 4.6 * x * aim - 3 * pan + 4 * hold - 6 * kick });
    set(body, {
      d: `M${shoulder} 7a2 ${2 * h} 0 0 0 1.759 ${-1.048 * h}l.489 ${-.904 * h}a2 ${2 * h} 0 0 1 1.759 ${-1.048 * h}h3.993
          a2 ${2 * h} 0 0 1 1.76 ${1.05 * h}l.486 ${.9 * h}a2 ${2 * h} 0 0 0 1.76 ${1.05 * h}
          H20a2 2 0 0 1 2 2V${bottom - 2}a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z`,
    });
    const rise = 1.4 * near * free + 1.5 * kick * (1 - flare);
    set(button, { d: rise > 0 ? `M18.9 ${7 - rise}h1.1` : "" });

    // Close the iris inward without losing the outer diameter of the lens.
    const radius = 4 + .44 * near * free + .74 * hunt - .82 * hold + .7 * kick;
    const aperture = (radius - 2) * (1 - shut);
    set(lens, { cx: 12 + dx, cy: 13 + dy, r: (radius + aperture) / 2, "stroke-width": radius - aperture });
    pose(flash, { cx: 17.9, cy: 2.6, sx: flare });
  };
};

export const Sparkle: Drawing = root => {
  const star = part(root, "path");
  const glint = "M0-3Q.25-.25 3 0Q.25.25 0 3Q-.25.25-3 0Q-.25-.25 0-3Z";
  const first = path(root, glint, { "stroke-width": 1 });
  const second = path(root, glint, { "stroke-width": 1 });

  return ({ near, x, y, over, hold, t, click }) => {
    // The camera shutter lights the glint a beat later.
    const flash = (1 - hold) * pulse(click, .04, .345, .64);
    const recoil = (1 - hold) * pulse(click, .54, .68, .94);
    const sparks = (1 - hold) * pulse(click, .21, .47, .91);
    const free = 1 - hold - flash;
    const look = free * (1 - .48 * over);
    const live = over * free * energy(t);
    const beat = t % 1.92;
    const tall = live * pulse(beat, 0, .17, .36);
    const wide = live * pulse(beat, .31, .51, .82);
    const spin = live * wave(t, 1.92);

    // Each tip has its own reach. A diagonal approach pulls two tips out
    // together and shortens the two trailing points.
    const width = 9.186 - 1.05 * near * look - 2.8 * tall + 1.85 * wide - 4.3 * hold + 1.4 * flash - 2 * recoil;
    const height = 9.186 - 1.05 * near * look + 1.95 * tall - 2.5 * wide - 2.6 * hold + 1.85 * flash + .7 * spin;
    const waist = 1 - .19 * near * look - .19 * (wide + tall) - .42 * hold + .12 * flash;
    const tip = .983 * waist;
    const neck = 2.034 * waist;
    const base = 3.628 * waist;
    const left = width - 3.2 * x * look, right = width + 3.2 * x * look;
    const top = height - 3.2 * y * look, bottom = height + 3.2 * y * look;
    const cap = `a${waist} ${waist} 0 0 1`;
    const joint = `a${2 * waist} ${2 * waist} 0 0 0`;
    set(star, {
      d: `M${-tip} ${-top}${cap} ${2 * tip} 0L${neck} ${-base}${joint} ${base - neck} ${base - neck}
          L${right} ${-tip}${cap} 0 ${2 * tip}L${base} ${neck}${joint} ${neck - base} ${base - neck}
          L${tip} ${bottom}${cap} ${-2 * tip} 0L${-neck} ${base}${joint} ${neck - base} ${neck - base}
          L${-left} ${tip}${cap} 0 ${-2 * tip}L${-base} ${-neck}${joint} ${base - neck} ${neck - base}Z`,
    });
    pose(star, { cx: 0, cy: 0, x: 12 + 1.2 * x * look, y: 12 + 1.2 * y * look });
    pose(root, { turn: 4 * (x - y) * look + 14 * spin + 8 * wide - 22 * hold + 16 * flash - 10 * recoil });
    const distance = 6.65 + 2.8 * (1 - hold) * pulse(click, .1, .67, 1);
    pose(first, { cx: 0, cy: 0, x: 12 + distance, y: 12 - distance, sx: mix(.83 * tall, 1, sparks), turn: 40 * sparks });
    pose(second, { cx: 0, cy: 0, x: 12 - distance, y: 12 + distance, sx: mix(.75 * wide, .8, sparks), turn: -38 * sparks });
  };
};

// On exit the loop clock stops. Turn home along the shorter arc, so even a
// hand pointing straight down keeps its length as it returns to twelve.
function hand(length: number, angle: number, spin: number, over: number, skip: number) {
  const offset = spin - 360 * Math.round(spin / 360);
  const rad = (angle + offset * ramp(over, 0, .45) + skip % 360) * Math.PI / 180;
  return `M12 12l${length * Math.sin(rad)} ${-length * Math.cos(rad)}`;
}

export const Clock3: Drawing = root => {
  part(root, "circle", { cx: 12, cy: 12, r: 10 });
  const hands = part(root, "path");

  return ({ near, x, y, over, t, hold, click }) => {
    const jump = (1 - hold) * (ramp(click, 0, .14) - ramp(click, .6, .94));
    const land = (1 - hold) * pulse(click, .4, .56, .78);
    const free = 1 - hold - jump;
    const look = free * (1 - over);
    const live = over * free;
    const count = Math.floor(t / .56);
    const tick = t - count * .56;
    const step = count + ramp(tick, .025, .205) + .085 * pulse(tick, .15, .22, .32);
    const follow = count + ramp(tick, .076, .245) + .06 * pulse(tick, .21, .28, .42);
    const stretch = live * energy(t) * (pulse(tick, 0, .12, .24) - .52 * pulse(tick, .23, .32, .51));
    const wind = live * wave(t, 1.12);
    const hop = jump * pulse(click, 0, .26, .54);
    const squash = .135 * hold - .07 * stretch - .075 * hop + .12 * land;
    pose(root, {
      sx: 1 + .52 * squash, sy: 1 - squash,
      x: .75 * x * look, y: .85 * y * look + 1.45 * hold - 1.75 * hop + .6 * land,
    });

    // Four distinct ticks at status-mark size. On release, skip ahead in
    // two quick bounds and let the short hand catch up on landing.
    const skip = 155 * ramp(click, 0, .31) + 205 * ramp(click, .3, .69) + 19 * pulse(click, .63, .71, .9);
    const minute = (-41 * near + 22 * x) * look - 37 * over * (1 - hold) - 63 * hold;
    const hour = 90 + (-24 * near + 25 * y) * look + 7 * wind - 56 * hold - 9 * jump + 17 * land;
    set(hands, {
      d: hand(6 + .6 * near * look + .91 * stretch + .7 * hop - 1.1 * hold, minute, 90 * step, over, skip)
        + hand(4 + near * look + .55 * live + .6 * hold + 1.2 * land, hour, 7.5 * follow, over, 30 * land),
    });
  };
};

const pastThree = 90 + Math.atan(.5) * 180 / Math.PI;

export const History: Drawing = root => {
  const track = part(root, "g");
  const rim = part(track, "path");
  const arrow = part(track, "path");
  const hands = part(root, "path");

  return ({ near, x, y, over, open, t, hold, click }) => {
    const rewind = (1 - hold) * (ramp(click, 0, .14) - ramp(click, .6, .99));
    const free = 1 - hold - rewind;
    const look = free * (1 - .8 * over);
    const live = free * over;
    const beat = t % 2.1;
    const pull = live * energy(t) * (pulse(beat, 0, .33, .91) + .68 * pulse(beat, .91, 1.16, 1.66));
    const drift = live * wave(t, 2.1);
    const kick = rewind * (1 - 1.35 * ramp(click, .26, .55) + .45 * ramp(click, .57, .81));
    const bend = near * look + 1.25 * pull - 1.4 * hold + 1.8 * kick;
    const curl = near * look + 1.1 * live + .35 * pull + 1.2 * rewind;
    const turn = (-19 * near + 9 * x) * look + 21 * hold - 21 * pull - 7 * drift - 12 * open * live - 35 * kick;
    pose(track, { turn });
    set(rim, {
      d: `M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L${3 - curl} ${8 + .48 * bend}`,
    });
    set(arrow, {
      d: `M${3 - .6 * curl - .34 * bend} ${3 + .22 * bend}L${3 - curl} ${8 + .48 * bend}L${8 - 1.85 * curl} ${8 - .62 * bend - .45 * curl}`,
    });

    // Integrate the slowing rewind so the phase never jumps backwards
    // when the menu opens. The long hand settles to one lap in six seconds.
    const laps = t / 6 + .58 * (1 - Math.exp(-t / 1.84));
    const spin = -360 * (laps + (.066 - .043 * open) * wave(laps, .5));
    const sweep = -360 * ramp(click, .02, .74) - 22 * pulse(click, .68, .76, .94);
    const minute = (-40 * near + 21 * y) * look + 51 * hold;
    const hour = pastThree + (-30 * near + 19 * x) * look + 41 * hold - 12 * drift;
    set(hands, {
      d: hand(5 - .3 * live + .55 * hold, minute, spin, over, sweep)
        + hand(Math.sqrt(20) - .7 * live, hour, spin / 12, over, -30 * rewind),
    });
  };
};
