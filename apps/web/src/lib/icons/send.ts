import { energy, mix, part, path, pose, pulse, ramp, set, wave, type Drawing } from "./art.ts";

export const ArrowUp: Drawing = root => {
  // A local viewport crops the travelling arrow without clipping the button tooltip.
  const window = part(root, "svg", { x: -3, y: -3, width: 30, height: 30, viewBox: "-3 -3 30 30", overflow: "hidden" });
  const arrow = path(window, "");
  const exhaust = path(window, "");

  return ({ near, x, y, over, sleep, hold, t, click }) => {
    // Open the wings before each downstroke. The second beat catches the
    // arrow in midair, then both wings spread to cushion the landing.
    const phase = t % 2.2;
    const motion = over * energy(t) * (1 - pulse(click, .22, .7, .98));
    const open = motion * (pulse(phase, 0, .12, .28) + pulse(phase, .27, .43, .61));
    const beat = motion * (.85 * pulse(phase, .11, .27, .44) + pulse(phase, .43, .61, .9));
    const lift = motion * (.7 * pulse(phase, .12, .35, .66) + pulse(phase, .39, .68, 1));
    const land = motion * pulse(phase, .88, 1.03, 1.28);
    const glide = motion * wave(t, 1.1);

    // A keyboard send can disable the button immediately. Let the incoming
    // arrow inherit that change, keeping the outgoing arrow awake.
    const grounded = 1 - ramp(click, 0, .015) + ramp(click, .22, .4);
    const droop = sleep * grounded;
    const wake = pulse(sleep, 0, .2, .95) * grounded;
    const hop = pulse(sleep, 0, .09, .28) * grounded;

    // Finish the draw before takeoff, even as the player's pressure eases off.
    const arrive = ramp(click, .4, .72);
    const free = (1 - hold) * (1 - ramp(click, 0, .05) + arrive);
    const launch = (1 - hold) * (ramp(click, .075, .22) - arrive);
    const draw = 1 - free - launch;
    const aim = x * (free + .4 * draw);

    const point = 5 + near * (1.5 - 2 * over) + y * (.85 - .5 * over) + .56 * glide + 1.2 * open - 2 * lift + 1.6 * land;
    const tip = mix(point + 2 * droop, 2.6, wake) * free + 8.6 * draw + 3.4 * launch;
    const tail = (19 + .55 * near + .45 * y - .45 * glide + .55 * open - 2.6 * lift + .6 * land - 2.1 * hop) * free
      + 20.25 * draw + 20 * launch;

    // Rotate each seven-by-seven arm about the point without changing its
    // length. A little flex at midspan lets the wingtips trail the hinge.
    const sweep = 10 * near - 15 * open + 11 * beat - 14 * land + 10 * droop - 12 * wake;
    const angle = (sweep * free - 7.5 * draw + 18 * launch) * Math.PI / 180;
    const span = 7 * (Math.cos(angle) - Math.sin(angle));
    const depth = 7 * (Math.cos(angle) + Math.sin(angle));
    const flex = (1.2 * droop + .8 * beat - open) * free - .6 * draw;
    const elbow = span / 2 + flex;
    const joint = tip + depth / 2 - flex;
    const wing = 1.25 * aim;
    function silhouette(dy: number) {
      return `M${12 - span} ${tip + depth + dy + wing}Q${12 - elbow} ${joint + dy} 12 ${tip + dy}Q${12 + elbow} ${joint + dy} ${12 + span} ${tip + depth + dy - wing}
        M12 ${tip + dy}Q${12 + 2.8 * aim} ${tail - 4 + dy} ${12 - aim} ${tail + dy}`;
    }

    // Two passes of the same stroke trade places in the window. A second
    // press pulls the nearer one back into the drawn position.
    const slide = ramp(click, .17, .64);
    const distance = 32 * mix(slide, ramp(slide, .34, .66), hold);
    const bounce = -1.4 * pulse(click, .54, .68, .95) * (1 - wake) * (1 - hold);
    const dy = bounce - distance;
    const d = distance === 0 || distance === 32 ? silhouette(bounce) : silhouette(dy) + silhouette(dy + 32);
    set(arrow, { d });
    pose(arrow, { x: .65 * aim, turn: 13 * aim });
    const flare = (1 - hold) * pulse(click, .18, .32, .45);
    const trail = 21 - 9 * ramp(click, .21, .46);
    set(exhaust, { d: flare ? `M12 ${trail}v${-4 * flare}` : "", opacity: flare });
    set(root, { "data-launch": click > 0 && click < .52 ? 1 : 0 });
  };
};
