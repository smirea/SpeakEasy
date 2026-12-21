import { pose, pulse, ramp, set, wave, register, zoom } from "@whimsical-icons/lucide-svelte/runtime";

// Keep native emoji and workspace artwork intact. The little bits of ink
// around them are drawn in the same 24-unit coordinates as the button icons.
const star = "M0-4Q0 0 4 0Q0 0 0 4Q0 0-4 0Q0 0 0-4Z";
const heart = "M0 3C-8-1-3-6 0-3C3-6 8-1 0 3Z";
const rays = "M-4 0l-2-2M0-1v-4M4 0l2-2";
const drops = "M0-3Q-4 1 0 3Q4 1 0-3Z";
const speed = "M0-2h-5M-2 1h-6M0 4h-3";
const spark = "M0-3V3M-3 0H3";
const confetti = "M-4 2l-2-3M-1-2l1-4M3 0q4-4 5-1t-2 2";
const bounce = "M-4 0H4";
const note = "M0 2V-4L4-3M0 2a1.6 1 0 1 1-3.2 0a1.6 1 0 1 1 3.2 0";
const bolt = "M0-5L-3 0H1L-1 5L4-1H0Z";

function ink(d: string, x: number, y: number, size: number, turn = 0) {
  return { d, x, y, size, turn };
}

interface Gesture {
  reach: number;
  rock: number;
  beat: number;
  hold: number;
  pop: number;
  echo: number;
}

type Reaction = (g: Gesture) => {
  x?: number;
  y?: number;
  turn?: number;
  width?: number;
  height?: number;
  mark: ReturnType<typeof ink>;
};

// A reaction owns its anticipation, loop, windup, release and tiny afterbeat.
// The key order is also the picker's familiar reading order.
const reactions: Record<string, Reaction> = {
  "👍": ({ reach, beat, hold, pop, echo }) => ({
    turn: -11 * reach - 8 * beat + 19 * hold - 20 * pop, y: 2 * hold - 3 * beat - 4 * pop,
    mark: ink(rays, 16, .5 - 2 * beat - 3 * pop, .5 * reach + beat + pop + .4 * echo),
  }),
  "❤️": ({ reach, beat, hold, pop, echo }) => ({
    width: .1 * reach + .16 * beat + .15 * hold, height: .18 * beat - .21 * hold + .22 * pop,
    mark: ink(heart, 23 + echo, 2 - 4 * echo, .4 * reach + .75 * beat + .91 * pop + .6 * echo, 14),
  }),
  "😂": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: 9 * reach + 12 * rock - 16 * hold + 23 * pop, y: -2.8 * beat + 1.2 * hold, height: -.15 * beat - .18 * hold,
    mark: ink(drops, 2 - 3 * pop, 13 + 7 * beat + 6 * echo, .45 * reach + .8 * beat + pop + .65 * echo, 25),
  }),
  "🎉": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: -14 * reach + 9 * rock + 22 * hold - 12 * pop, x: -2 * hold - 4 * pop, y: 2 * hold + 3 * pop,
    mark: ink(confetti, 18 + 5 * pop, 6 - 4 * beat - 6 * pop + 4 * echo, .55 * reach + .72 * beat + pop + .7 * echo, 31 + 60 * echo),
  }),
  "🔥": ({ reach, rock, beat, hold, pop, echo }) => ({
    height: .15 * reach + .13 * beat - .25 * hold + .22 * pop, turn: 8 * rock - 7 * hold, y: -3 * pop,
    mark: ink("M0 2l1-2M-5 0l-1-2M3-3l1-1", 14 + 4 * rock, 3 - 3 * beat - 4 * echo, .45 * reach + .8 * beat + pop + .6 * echo),
  }),
  "👀": ({ reach, rock, beat, hold, pop }) => ({
    x: -1.7 * reach + 3 * rock + 4 * pop, height: .18 * reach - .3 * beat - .45 * hold + .2 * pop,
    mark: ink("M-2-3Q2-6 2-2T0 1M0 4h.01", 23 + 2 * pop, 3 - 2 * pop, .6 * reach + .6 * beat + .97 * pop, -10 * rock),
  }),
  "✅": ({ reach, beat, hold, pop, echo }) => ({
    turn: -8 * reach + 9 * beat - 14 * hold + 9 * pop, y: -2 * beat + 3 * hold + 2 * pop - 2 * echo, height: -.24 * hold,
    mark: ink("M-4-1L-1 2L4-4", 22 + 3 * pop, 2 - 3 * echo, .48 * reach + .7 * beat + pop + .5 * echo),
  }),
  "🙏": ({ reach, beat, rock, hold, pop }) => ({
    y: -1.6 * reach + 2 * beat + 3 * hold - 4 * pop, turn: 4 * rock, width: -.17 * hold + .1 * pop,
    mark: ink("M-5 1Q0-3 5 1Q0 4-5 1", 10, -.5 + beat - 3 * pop, .54 * reach + .36 * beat + .82 * pop, 8 * rock),
  }),
  "🙌": ({ reach, beat, rock, hold, pop, echo }) => ({
    y: -2 * reach - 3 * beat + 4 * hold - 5 * pop, turn: -10 * rock - 8 * hold + 7 * echo,
    mark: ink(rays, 12, -3 * beat - 4 * pop, .55 * reach + beat + pop),
  }),
  "🤔": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: -17 * reach - 7 * rock + 13 * hold + 21 * pop, x: -beat - 2 * hold + 2 * pop,
    mark: ink("M-4 2h.01M-1 0h.01M2-2h.01", 21, 3 - 2 * beat - 3 * echo, .65 * reach + .6 * beat + pop + .65 * echo),
  }),
  "💯": ({ reach, beat, rock, hold, pop, echo }) => ({
    x: 2 * rock - 3 * hold + 4 * pop, turn: -13 * reach - 7 * beat + 10 * hold, width: .19 * pop,
    mark: ink("M-6 0Q-3-2 6-2M-2 2L4 1", 11 + 4 * rock + 3 * pop, 24, .45 * reach + .6 * beat + pop + .6 * echo, -9),
  }),
  "💡": ({ reach, rock, beat, hold, pop }) => ({
    turn: 12 * reach + 12 * rock - 19 * hold + 13 * pop, y: -2 * beat + 2 * hold - 3 * pop,
    mark: ink("M-11 2l-2-2M-6-3l-1-3M0-5v-4M6-3l1-3M11 2l2-2", 12, 4 - 3 * pop, .58 * reach + .62 * beat + pop),
  }),
  "😊": ({ reach, rock, beat, hold, pop }) => ({
    turn: 11 * reach + 6 * rock + 14 * hold - 15 * pop, y: 1.7 * beat + 2 * hold - 2 * pop, height: -.14 * hold,
    mark: ink("M-3 0l1-2M0 0l1-2M3 0l1-2", 3, 15 + 2 * beat, .35 * reach + .57 * beat + .88 * pop),
  }),
  "🚀": ({ reach, beat, rock, hold, pop, echo }) => ({
    x: 1.6 * reach + 2 * beat - 3 * hold + 5 * pop, y: -reach - 2 * beat + 3 * hold - 5 * pop, turn: 8 * rock - 14 * hold + 8 * echo,
    mark: ink(speed, 4 + beat, 19 - beat, .46 * reach + .7 * beat + pop + .8 * echo, -45),
  }),
  "😍": ({ reach, rock, beat, hold, pop, echo }) => ({
    y: -1.3 * reach - 2.5 * beat + 2 * hold - 3 * pop, turn: -12 * rock + 17 * hold - 19 * pop,
    mark: ink(heart, 2 + 2 * rock, 3 - 3 * beat - 5 * echo, .44 * reach + .73 * beat + pop + .64 * echo, -18),
  }),
  "✨": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: 16 * reach + 14 * rock - 27 * hold + 37 * pop, height: .15 * beat - .26 * hold + .12 * pop,
    mark: ink(star, 2 + 2 * rock, 15 - 7 * beat, .64 * reach + .57 * beat + pop + .8 * echo, 35 * rock),
  }),
  "🫶": ({ reach, beat, rock, hold, pop, echo }) => ({
    width: -.12 * reach - .16 * hold + .19 * pop, y: -1.8 * beat + 2 * hold - 2 * pop, turn: 7 * rock,
    mark: ink(heart, 12, 10 - 8 * beat - 11 * echo, .38 * reach + .7 * beat + pop + .68 * echo),
  }),
  "🤝": ({ reach, beat, rock, hold, pop }) => ({
    y: 1.3 * reach + 2.7 * rock + 3 * hold - 4 * pop, turn: -7 * beat + 9 * hold, width: -.18 * hold + .14 * pop,
    mark: ink("M-10 0L-13-1M10 0L13-1", 12, 6 + 2 * rock, .4 * reach + .82 * beat + pop),
  }),
  "😄": ({ reach, beat, rock, hold, pop, echo }) => ({
    y: -reach - 3 * beat + 2 * hold - 4 * pop + echo, turn: 7 * reach + 8 * rock - 9 * hold + 13 * pop, height: -.17 * hold,
    mark: ink(bounce, 12, 24, .56 * reach + .65 * beat + .8 * pop + .44 * echo),
  }),
  "🥳": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -14 * reach + 16 * rock + 20 * hold - 23 * pop, y: -3 * beat - 2 * echo,
    mark: ink(confetti, 1 - 2 * pop, 3 - 4 * beat + 6 * echo, .34 * reach + .8 * beat + pop + .65 * echo, -40 - 46 * echo),
  }),
  "💚": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: 11 * reach + 7 * rock - 11 * hold + 9 * pop, height: .16 * beat - .24 * hold + .24 * pop, y: -2 * beat,
    mark: ink("M-2 2Q-4-3 4-4Q5 3-2 2L1-1", 22 + 2 * beat, 2 - 4 * echo, .57 * reach + .54 * beat + pop + .55 * echo, 20 * rock),
  }),
  "😅": ({ reach, rock, beat, hold, pop }) => ({
    x: -1.4 * reach + 2.1 * rock + 3 * pop, turn: -12 * reach + 11 * beat - 17 * hold + 9 * pop, height: -.17 * hold,
    mark: ink(drops, 24 + 2 * pop, 3 + 10 * beat + 9 * pop, .46 * reach + .67 * beat + .94 * pop, -21),
  }),
  "😭": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -8 * reach + 11 * rock + 9 * hold, height: .11 * reach + .13 * beat - .23 * hold + .21 * pop,
    mark: ink("M-5-3v4M-4 3v.1M5-2v5M4-4v.1", 12, 22 + 3 * beat + 5 * echo, .45 * reach + .65 * beat + pop + .6 * echo),
  }),
  "🤣": ({ reach, rock, beat, hold, pop, echo }) => ({
    x: 3.1 * rock + 2 * hold - 4 * pop, turn: -19 * reach + 24 * rock - 22 * hold + 41 * pop, y: -1.8 * beat,
    mark: ink("M-3 2Q1 2 3-2M1 5l3-2", 21, 17 - 3 * rock, .43 * reach + .67 * beat + pop + .5 * echo),
  }),
  "👋": ({ reach, rock, beat, hold, pop, echo }) => ({
    x: -2 * reach + 3 * rock, turn: -17 * reach + 25 * rock - 29 * hold + 32 * pop - 13 * echo, y: -1.6 * beat,
    mark: ink("M0-4Q4 0 0 4M3-5Q8 0 3 5", 20 + rock, 8, .54 * reach + .4 * beat + pop),
  }),
  "😎": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: 14 * reach + 5 * rock - 12 * hold + 17 * pop, y: 1.6 * beat + 3 * hold - 2 * pop,
    mark: ink(star, 12 + 6 * rock + 6 * pop, 9 + 1.6 * beat, .43 * reach + .42 * beat + .88 * pop + .52 * echo, 32 * rock),
  }),
  "😮": ({ reach, beat, rock, hold, pop }) => ({
    width: -.15 * reach + .17 * hold + .1 * pop, height: .12 * reach + .16 * beat - .25 * hold + .27 * pop, y: -1.6 * beat, turn: 6 * rock,
    mark: ink("M0-4v4M0 3v.1", 24, 3 - 2 * beat, .4 * reach + .62 * beat + pop, 19),
  }),
  "🥰": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: 14 * reach - 15 * rock + 16 * hold - 20 * pop, width: .11 * beat + .15 * hold - .1 * pop, y: -2 * echo,
    mark: ink(heart, 23 + beat, 21 + 2 * rock - 4 * echo, .47 * reach + .61 * beat + .8 * pop + .65 * echo, 26 * rock),
  }),
  "🤞": ({ reach, beat, rock, hold, pop }) => ({
    turn: -16 * reach + 12 * rock + 23 * hold - 27 * pop, y: -1.7 * beat, width: -.15 * hold + .16 * pop,
    mark: ink(star, 19 - 2 * rock, 2 - 3 * pop, .42 * reach + .57 * beat + pop, 31 * rock),
  }),
  "🌱": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: 9 * reach + 14 * rock + 10 * hold - 12 * echo, height: .1 * reach + .14 * beat - .32 * hold + .23 * pop, y: -1.7 * beat + 3 * hold - 3 * pop,
    mark: ink("M-3 2Q-2-3 3-2Q2 3-3 2Z", 3 + 3 * rock, 8 - 4 * beat - 5 * echo, .4 * reach + .69 * beat + pop + .6 * echo, -20 * rock),
  }),
  "👎": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: 11 * reach + 7 * rock - 18 * hold + 16 * pop, y: 1.4 * reach + 2.4 * beat - 2 * hold + 4 * pop - echo,
    mark: ink(rays, 13, 23 + 2 * pop, .35 * reach + .7 * beat + .87 * pop, 180),
  }),
  "📌": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -13 * reach + 16 * rock - 25 * hold + 16 * pop - 8 * echo, x: 2 * hold - 3 * pop, y: 1.6 * beat - 3 * hold + 3 * pop,
    mark: ink("M-5 1L-1 0M1 2L0 5M-3 4L-2 2", 5, 20, .5 * reach + .57 * beat + pop + .43 * echo),
  }),
  "☕": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: -10 * reach + 6 * rock + 18 * hold - 24 * pop, y: -1.5 * beat - 2 * hold + 2 * echo,
    mark: ink("M-3 3C1-1-6-1-2-5M2 3C6 0 0 0 4-3", 11 + 2 * rock, 1 - 3 * beat - 4 * echo, .5 * reach + .39 * beat + .9 * pop + .67 * echo),
  }),
  "⚡": ({ reach, rock, beat, hold, pop }) => ({
    x: 1.6 * rock - 2 * pop, y: -.9 * reach - 2 * beat - 3 * hold + 4 * pop, turn: 9 * reach - 18 * hold + 13 * pop, height: -.23 * hold + .2 * pop,
    mark: ink(bolt, 21 + 2 * rock, 13 + 4 * beat, .45 * reach + .7 * beat + .91 * pop, 16 * rock),
  }),
  "💪": ({ reach, rock, beat, hold, pop }) => ({
    turn: -12 * reach + 8 * rock + 18 * hold - 21 * pop, y: -2 * beat + 1.5 * hold, width: .13 * beat - .16 * hold + .26 * pop,
    mark: ink(rays, 20, 9 - 3 * beat, .46 * reach + .69 * beat + pop, 41),
  }),
  "👏": ({ reach, beat, rock, hold, pop, echo }) => ({
    width: .12 * reach - .17 * beat - .19 * hold + .18 * pop, turn: 11 * reach + 14 * rock - 17 * hold + 19 * pop, x: 1.7 * beat,
    mark: ink(rays, 9, 3 - 2 * echo, .38 * reach + beat + pop + .55 * echo, -20),
  }),
  "🙃": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: 21 * reach + 19 * rock - 39 * hold + 175 * pop, y: 2 * beat - 2 * hold + echo,
    mark: ink("M-4 1Q-3-3 3-1L2-3M3-1L1 1", 12, 1, .55 * reach + .52 * beat + pop + .4 * echo),
  }),
  "🤯": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -8 * reach + 8 * rock + 15 * hold - 18 * pop, height: .16 * beat - .28 * hold + .24 * pop, y: 2 * hold - 3 * pop,
    mark: ink("M-7 0l-2-3M-3-3L0-6L2-3M7 0l2-4", 12, 1 - 3 * pop - 4 * echo, .49 * reach + .6 * beat + pop + .61 * echo),
  }),
  "🧡": ({ reach, beat, rock, hold, pop, echo }) => ({
    y: -1.4 * reach - 3 * beat + 2 * hold - 4 * pop, turn: -13 * reach + 9 * rock + 14 * hold - 14 * pop, width: .13 * beat + .17 * hold,
    mark: ink(heart, 1 + 3 * echo, 7 - 5 * beat - 5 * echo, .45 * reach + .61 * beat + pop + .57 * echo, -20),
  }),
  "🫠": ({ reach, rock, beat, hold, pop, echo }) => ({
    height: -.12 * reach - .16 * beat - .31 * hold + .17 * pop, width: .12 * reach + .15 * beat + .23 * hold, y: 1.8 * reach + 2 * beat + 4 * hold - 3 * pop, turn: 5 * rock,
    mark: ink("M-7 0Q-5-2-2 0T3 0T8 0", 12, 22, .42 * reach + .55 * beat + .8 * hold + .76 * echo),
  }),
  "🗓️": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -8 * reach + 7 * rock + 11 * hold - 19 * pop, height: -.17 * beat - .25 * hold + .12 * echo, y: -2 * beat,
    mark: ink("M-3 0L-1 2L4-4", 21 + 2 * echo, 4 - 2 * pop - 4 * echo, .42 * reach + .57 * beat + .8 * pop + .69 * echo),
  }),
  "⏳": ({ reach, rock, beat, hold, pop, echo }) => ({
    turn: 19 * reach + 18 * rock - 30 * hold + 165 * pop, height: -.17 * hold + .1 * echo,
    mark: ink("M-2-3v.1M0 0v.1M2 3v.1", 12 + 3 * rock, 12 + 4 * beat, .45 * reach + .48 * beat + .82 * pop, 40 * rock),
  }),
  "🏆": ({ reach, beat, rock, hold, pop, echo }) => ({
    y: -1.5 * reach - 3 * beat + 3 * hold - 5 * pop + 2 * echo, turn: 8 * rock + 9 * hold - 12 * pop, height: -.14 * hold,
    mark: ink(star, 21 + rock, 3 - 3 * beat, .53 * reach + .7 * beat + pop + .57 * echo, 47 * beat),
  }),
  "💬": ({ reach, beat, rock, hold, pop, echo }) => ({
    width: .13 * reach + .16 * beat - .22 * hold + .2 * pop, turn: -9 * reach + 8 * rock - 15 * hold + 12 * pop, y: -1.6 * beat,
    mark: ink("M-3 0h.1M0 0h.1M3 0h.1", 19 + 3 * echo, 4 - 2 * beat - 4 * echo, .48 * reach + .57 * beat + .94 * pop + .54 * echo),
  }),
  "🛠️": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: -14 * reach - 22 * beat - 31 * hold + 29 * pop - 12 * echo, x: 1.6 * rock, y: -1.7 * beat + 2 * pop,
    mark: ink(spark, 22, 11 + 4 * rock, .57 * reach + .81 * beat + pop, 32 * rock),
  }),
  "🤖": ({ reach, rock, beat, hold, pop, echo }) => ({
    x: 1.8 * rock, turn: 11 * reach + 8 * rock - 14 * hold + 16 * pop, height: .09 * beat - .22 * hold + .15 * pop,
    mark: ink(note, 22, 5 - 3 * beat - 4 * echo, .58 * reach + .58 * beat + .84 * pop + .56 * echo, -16 * rock),
  }),
  "⭐": ({ reach, beat, rock, hold, pop, echo }) => ({
    turn: 18 * reach + 22 * rock - 36 * hold + 69 * pop - 16 * echo, y: -2 * beat + 2 * hold - 2 * pop,
    mark: ink(star, 4 + 2 * rock, 5 - 3 * beat, .43 * reach + .74 * beat + .9 * pop + .58 * echo, 50 * beat),
  }),
  "📝": ({ reach, beat, rock, hold, pop, echo }) => ({
    x: 2.3 * rock - 2 * hold + 3 * pop, y: -2 * beat + 2 * hold - 2 * pop, turn: -11 * reach + 7 * rock - 18 * hold + 17 * pop,
    mark: ink("M-6 1Q-4-2-2 0T2 0L6-1", 11 + 3 * rock + 4 * echo, 24, .42 * reach + .6 * beat + pop + .5 * echo),
  }),
};

export const supported = Object.keys(reactions);

const normalizedReactions = new Map(
  Object.entries(reactions).map(([key, reaction]) => [key.replaceAll("\uFE0F", ""), reaction]),
);

// Uploaded stickers can be any image. Give them a little landing shadow.
const sticker: Reaction = ({ reach, rock, beat, hold, pop, echo }) => ({
  turn: -12 * reach + 10 * rock + 14 * hold - 23 * pop + 8 * echo,
  y: -2 * beat + 2 * hold - 3 * pop, height: -.14 * hold + .1 * pop,
  mark: ink(bounce, 12, 25, .4 * reach + .6 * beat + pop + .42 * echo),
});

export function react(emoji: string) {
  const act = normalizedReactions.get(emoji.replaceAll("\uFE0F", "")) ?? sticker;
  let seed = 0;
  for (const char of emoji) seed = (seed * 31 + char.codePointAt(0)!) % 11;
  const period = 1.12 + seed * .067;
  return (node: HTMLSpanElement) => {
    const detail = node.querySelector("path")!;
    return register(node, state => {
      const glyph = node.firstElementChild as HTMLElement;
      const { near, over, t, hold, click } = state;
      const pop = (1 - hold) * pulse(click, 0, .26, .61);
      const echo = (1 - hold) * pulse(click, .29, .56, .98);
      const free = 1 - hold - pop;
      const live = over * free;
      const phase = (t / period) % 1;
      const { mark, x = 0, y = 0, turn = 0, width = 0, height = 0 } = act({
        reach: near * free * (1 - .65 * over * ramp(t, 0, .22)), hold, pop, echo,
        rock: live * wave(phase, 1),
        beat: live * (pulse(phase, 0, .18, .43) + .66 * pulse(phase, .43, .56, .81)),
      });
      const size = zoom(state);
      const dx = x + 2 * state.x * free;
      const dy = y + 2 * state.y * free;
      glyph.style.transform = `translate(${dx * 100 / 24}%,${dy * 100 / 24}%) rotate(${turn}deg) scale(${size * (1 + width)},${size * (1 + height)})`;
      set(detail, { d: mark.d, opacity: ramp(mark.size, .04, .53) });
      pose(detail, { cx: 0, cy: 0, x: mark.x, y: mark.y, sx: Math.max(.5, mark.size), turn: mark.turn });
    });
  };
}
