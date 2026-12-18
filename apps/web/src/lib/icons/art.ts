// A drawing owns its SVG parts. The player blends the inputs so a gesture can
// change direction at any point without restarting the drawing or its clock.
export interface Pose {
  /** Proximity in [0,1]. A focused, hovered or open control also draws near. */
  near: number;
  /** Gaze vector in [-1,1], already weighted by proximity. */
  x: number;
  y: number;
  /** Hover, keyboard focus or open switch, blended in [0,1]. */
  over: number;
  /** Persistent state. Expanded emails and selected pages can be open while still. */
  open: number;
  /** How much of the previous glyph remains after a control changes direction. */
  swap: number;
  /** Disabled pose. Falls from 1 to 0 when the control becomes available. */
  sleep: number;
  /** Pressure in [0,1], independent of hover and release. */
  hold: number;
  /** Seconds of local loop time. Weight looping motion by over. */
  t: number;
  /** Linear release timeline from 0 to 1 over 560ms. Idle is 1. */
  click: number;
}

export type Paint = (state: Readonly<Pose>) => void;
export type Drawing = (root: SVGGElement) => Paint;
export const rest: Readonly<Pose> = { near: 0, x: 0, y: 0, over: 0, open: 0, swap: 0, sleep: 0, hold: 0, t: 0, click: 1 };

export function clamp(n: number) {
  return Math.min(1, Math.max(0, n));
}

export function mix(a: number, b: number, weight: number) {
  return a + (b - a) * weight;
}

export function ramp(t: number, start: number, end: number) {
  const u = clamp((t - start) / (end - start));
  return u * u * (3 - 2 * u);
}

export function pulse(t: number, start: number, peak: number, end: number) {
  if (t <= start || t >= end) return 0;
  return t < peak ? ramp(t, start, peak) : 1 - ramp(t, peak, end);
}

/** Keep the loop alive at a quieter amplitude after the initial greeting. */
export function energy(t: number) {
  return 1 - .42 * ramp(t, 2.4, 4.2);
}

export function wave(t: number, period: number, phase = 0) {
  return Math.sin(2 * Math.PI * (t / period + phase));
}

type Attributes = Record<string, number | string>;

export function set(node: SVGElement, attrs: Attributes) {
  for (const key in attrs) {
    const value = attrs[key];
    const text = typeof value === "number" ? String(Math.round(value * 1000) / 1000) : value;
    if (node.getAttribute(key) !== text) node.setAttribute(key, text);
  }
}

export function part<K extends keyof SVGElementTagNameMap>(parent: SVGElement, tag: K, attrs?: Attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  if (attrs) set(node, attrs);
  parent.append(node);
  return node;
}

export function path(parent: SVGElement, d: string, attrs?: Attributes) {
  return part(parent, "path", { d, ...attrs });
}

type Transform = { x?: number; y?: number; turn?: number; sx?: number; sy?: number; cx?: number; cy?: number };

/** Translate, rotate in degrees and stretch about a pivot in SVG coordinates. */
export function pose(node: SVGElement, { x = 0, y = 0, turn = 0, sx = 1, sy = sx, cx = 12, cy = 12 }: Transform) {
  const angle = turn * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const a = cos * sx, b = sin * sx, c = -sin * sy, d = cos * sy;
  const e = x + cx - a * cx - c * cy, f = y + cy - b * cx - d * cy;
  set(node, { transform: `matrix(${a} ${b} ${c} ${d} ${e} ${f})` });
}
