import {
  displayCurrencyMatch,
  findCurrencies,
  matchLeadingEquivalent,
  type CurrencyMatch,
} from "./currency.ts";
import type { List } from "./trip.ts";

export type DistanceUnit = "mi" | "km";
export type TemperatureUnit = "F" | "C";
export type TimeFormat = "12h" | "24h";

export const distanceUnits: readonly DistanceUnit[] = ["mi", "km"];
export const temperatureUnits: readonly TemperatureUnit[] = ["F", "C"];
export const timeFormats: readonly TimeFormat[] = ["12h", "24h"];

const KM_PER_MILE = 1.609344;

export type DistanceMatch = {
  kind: "distance";
  start: number;
  end: number;
  raw: string;
  value: number;
  max?: number;
  unit: DistanceUnit;
  /** True for speeds (`mph`, `mi/h`, `km/h`, `kph`). */
  perHour?: boolean;
  /** Leading modifier preserved when converting (`~`, `≈`, `+`, `-`). */
  prefix?: string;
  /** Trailing per-unit suffix absorbed only when deduplicating paired unit conversions like `10 km/day (~6.2 mi/day)`. */
  perUnit?: string;
  /** True when the match collapsed a paired metric/imperial conversion. */
  collapsed?: boolean;
};

export type TemperatureMatch = {
  kind: "temperature";
  start: number;
  end: number;
  raw: string;
  value: number;
  max?: number;
  unit: TemperatureUnit;
  /** Decimal precision derived from the source value (0 for integers, 1 for fractional). */
  precision: number;
  /** Leading approximation modifier preserved when converting (`~`, `≈`). */
  prefix?: string;
  /** True when the match collapsed a paired °F/°C conversion. */
  collapsed?: boolean;
};

export type TimeMatch = {
  kind: "timeFormat";
  start: number;
  end: number;
  raw: string;
  /** Start time in minutes since midnight (0..1439; 1440 for 24:00). */
  minutes: number;
  /** End time in minutes since midnight for ranges (`9:00 AM–5:00 PM`, `09:00–17:00`). */
  endMinutes?: number;
  /** Source clock format detected. */
  unit: TimeFormat;
  /** Leading approximation modifier preserved when converting (`~`, `≈`). */
  prefix?: string;
  /** True when the match collapsed a paired 12h/24h conversion (`14:30 (2:30 PM)`). */
  collapsed?: boolean;
};

export type UnitMatch =
  | (CurrencyMatch & { kind: "currency" })
  | DistanceMatch
  | TemperatureMatch
  | TimeMatch;

const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|[1-9]\d{0,2}(?:\.\d{3})+,\d{1,2}(?!\d)|\d+(?:\.\d+|,\d{1,2}(?!\d))?)`;
const RANGE_SEP_RE = /^\s*(?:[–—-]|\bto\b)\s*$/i;
// The lower number of a range that names its unit once (`5 - 10 km`, `between 15 and 20°C`).
const BARE_RANGE_SEP = String.raw`(?:(?<spaced>\s+[–—-]\s+)|\s*[–—]\s*|-|\s+to\s+|(?<and>\s+and\s+))$`;
const BETWEEN_RE = /\bbetween\s+$/i;
// A spaced dash also separates a label or time from what follows (`Day 3 - 20°C`, `10:30 - 5 km`).
const LABEL_BEFORE_RE =
  /(?:[:#]|(?<!\p{L})(?:days?|weeks?|options?|stops?|stages?|steps?|legs?|routes?|trails?|parts?|sections?|laps?|loops?|phases?|levels?|lines?|gates?|rooms?|floors?|zones?|no|number|nr|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*)$/iu;

function isBareRange(before: string, left: RegExpExecArray): boolean {
  const lead = before.slice(0, left.index);
  if (left.groups!.and) return BETWEEN_RE.test(lead);
  return !left.groups!.spaced || !LABEL_BEFORE_RE.test(lead);
}

const FILLER_RE = /^[\s~≈=/,·;|]*(?:(?:approx\.?|about|around|est\.?|roughly|or)\b[\s~≈=/,·;|]*)*$/i;
const DIST_PER_UNIT_RE = /^(\/(?:day|hr|hour|wk|week|mo|month|yr|year|trip|leg|way)\b)/i;

// Distance atoms: abbreviations (`km`, `mi`, `mph`, `km/h`, `kph`, `mi/h`) allow optional whitespace,
// full words require whitespace (or hyphen for compound modifiers like `5-mile` / `10-km`).
// Excludes area/volume suffixes (`²`, `³`, `^`) and fuel economy (`km/L`).
const DIST_ATOM_RE = new RegExp(
  String.raw`(?<![\p{L}\d./])(?:(?<approx>[~≈])\s*|(?<=^|[\s([{"'“‘—–])(?<sign>[+-]))?(?<num>${NUM})(?:(?:\s*(?<abbr>km\/h|kph|mi\/h|mph|kms?|mi))|(?:(?:\s+|-)(?<word>kilometres?|kilometers?|miles?))|(?:-(?<hyph>km|mi)))(?![\p{L}\d²³^])(?!\/[lL](?![\p{L}\d]))`,
  "giu",
);

const DIST_BARE_LEFT_RE = new RegExp(
  String.raw`(?<![\p{L}\d./])(?<approx>[~≈]\s*)?(?<num>${NUM})${BARE_RANGE_SEP}`,
  "iu",
);

// Standalone temperatures require a degree symbol (`°`/`º`) or an explicit word (`deg`/`degrees`/`Fahrenheit`/`Celsius`)
// so flight seats (`14C`, `22F`) and Japanese building floors (`3F`, `B1F`) are never matched.
const TEMP_ATOM_RE = new RegExp(
  String.raw`(?<![\p{L}\d.])(?:(?<approx>[~≈])\s*)?(?:(?<=^|[\s([{"'“‘—–,~≈])(?<sign>[-−+]))?(?<num>${NUM})(?:\s*[°º]\s*(?<degUnit>[FC])|\s*[°º]?\s*deg(?:rees?)?\s+(?<wordUnit>fahrenheit|celsius|centigrade|[FC])|\s+(?<fullUnit>fahrenheit|celsius|centigrade))(?![\p{L}\d])`,
  "giu",
);

// Relaxed temperature matcher used only inside bracketed/slash equivalents after an already-confirmed temperature
// (e.g. `72°F (22C)` or `22°C / 72F`).
const TEMP_EQUIV_ATOM_RE = new RegExp(
  String.raw`(?<![\p{L}\d.])(?:(?<approx>[~≈])\s*)?(?:(?<=^|[\s([{"'“‘—–,~≈/])(?<sign>[-−+]))?(?<num>${NUM})(?:\s*[°º]?\s*(?<unit>[FC])|\s*[°º]?\s*deg(?:rees?)?\s+(?<wordUnit>fahrenheit|celsius|centigrade|[FC])|\s+(?<fullUnit>fahrenheit|celsius|centigrade))(?![\p{L}\d])`,
  "giu",
);

const TEMP_BARE_LEFT_RE = new RegExp(
  String.raw`(?<![\p{L}\d.])(?<approx>[~≈]\s*)?(?:(?<=^|[\s([{"'“‘—–,~≈])(?<sign>[-−+]))?(?<num>${NUM})(?:\s*[°º])?${BARE_RANGE_SEP}`,
  "iu",
);

const MERIDIEM = String.raw`(?:a\.m\.|p\.m\.|[ap]m)`;

// 12-hour clock times (`9:30 AM`, `7pm`, `12:00 p.m.`). `a.m.`/`p.m.` require both dots so sentence periods stay outside.
const TIME_12_ATOM_RE = new RegExp(
  String.raw`(?<![\p{L}\d.:])(?:(?<approx>[~≈])\s*)?(?<hour>1[0-2]|0?[1-9])(?::(?<min>[0-5]\d))?\s*(?<meridiem>${MERIDIEM})(?![\p{L}\d])`,
  "giu",
);

// 24-hour clock times require two-digit hours (`00:00`–`23:59`, `24:00`) and no trailing `:SS` or meridiem,
// excluding elapsed timers (`0:07`, `1:02:09`), aspect ratios (`16:9`), ports, and ISO timestamps (`T14:30`).
const TIME_24_ATOM_RE = new RegExp(
  String.raw`(?<![\p{L}\d.:])(?:(?<approx>[~≈])\s*)?(?<hour>[01]\d|2[0-4]):(?<min>[0-5]\d)(?!:\d|[\p{L}\d]|\s*${MERIDIEM}(?![\p{L}\d]))`,
  "giu",
);

// Bare left-hand bound of a 12h range (`9–11 AM`, `9:30 - 11:30 AM`, `between 2 and 4 PM`).
const TIME_12_BARE_LEFT_RE = new RegExp(
  String.raw`(?<![\p{L}\d.:$€£¥₹])(?<approx>[~≈]\s*)?(?<hour>1[0-2]|0?[1-9])(?::(?<min>[0-5]\d))?${BARE_RANGE_SEP}`,
  "iu",
);

// Single-digit 24h left-hand bound paired with a two-digit 24h end (`9:00–17:00`, `5:00–14:00`).
const TIME_24_BARE_LEFT_RE = new RegExp(
  String.raw`(?<![\p{L}\d.:])(?<approx>[~≈]\s*)?(?<hour>[0-9]):(?<min>[0-5]\d)${BARE_RANGE_SEP}`,
  "iu",
);

function parseNumber(raw: string): number {
  let normalized: string;
  if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d{1,2}$/.test(raw)) {
    normalized = raw.replaceAll(".", "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(raw)) {
    normalized = raw.replace(",", ".");
  } else {
    normalized = raw.replaceAll(",", "");
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

function hasFraction(raw: string): boolean {
  if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d{1,2}$/.test(raw)) return true;
  if (/^\d+,\d{1,2}$/.test(raw)) return true;
  return raw.includes(".");
}

function parseDistanceUnit(raw: string): { unit: DistanceUnit; perHour: boolean } {
  const lower = raw.toLowerCase();
  if (lower === "km/h" || lower === "kph") return { unit: "km", perHour: true };
  if (lower === "mph" || lower === "mi/h") return { unit: "mi", perHour: true };
  if (lower.startsWith("km") || lower.startsWith("kilo")) return { unit: "km", perHour: false };
  return { unit: "mi", perHour: false };
}

function parseTemperatureUnit(raw: string): TemperatureUnit {
  return raw.trim().toUpperCase().startsWith("F") ? "F" : "C";
}

function findDistanceAtoms(text: string): DistanceMatch[] {
  const atoms: DistanceMatch[] = [];
  DIST_ATOM_RE.lastIndex = 0;
  for (const match of text.matchAll(DIST_ATOM_RE)) {
    const g = match.groups!;
    const value = parseNumber(g.num);
    if (!Number.isFinite(value)) continue;
    const rawUnit = g.abbr ?? g.word ?? g.hyph;
    if (!rawUnit) continue;
    const { unit, perHour } = parseDistanceUnit(rawUnit);
    const start = match.index;
    const end = start + match[0].length;
    const prefix = g.approx ?? g.sign;
    atoms.push({
      kind: "distance",
      start,
      end,
      raw: text.slice(start, end),
      value,
      unit,
      ...(perHour && { perHour: true }),
      ...(prefix && { prefix }),
    });
  }
  return atoms;
}

function mergeDistanceRanges(text: string, atoms: DistanceMatch[]): DistanceMatch[] {
  const spans: DistanceMatch[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const current = { ...atoms[i] };
    const next = atoms[i + 1];
    if (
      next &&
      next.unit === current.unit &&
      !!next.perHour === !!current.perHour &&
      next.value >= current.value &&
      RANGE_SEP_RE.test(text.slice(current.end, next.start))
    ) {
      current.max = next.value;
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      i++;
      spans.push(current);
      continue;
    }
    if (current.max === undefined && current.prefix !== "+" && current.prefix !== "-") {
      const prevEnd = spans.at(-1)?.end ?? 0;
      const before = text.slice(prevEnd, current.start);
      const left = DIST_BARE_LEFT_RE.exec(before);
      if (left?.groups && isBareRange(before, left)) {
        const lower = parseNumber(left.groups.num);
        if (Number.isFinite(lower) && lower <= current.value) {
          current.max = current.value;
          current.value = lower;
          current.start -= left[0].length;
          if (left.groups.approx) current.prefix = left.groups.approx.trim();
          current.raw = text.slice(current.start, current.end);
        }
      }
    }
    spans.push(current);
  }
  return spans;
}

function isPureDistanceEquivalent(
  inner: string,
  innerSpans: DistanceMatch[],
  primaryUnit: DistanceUnit,
  perHour: boolean,
  expectedPerUnit?: string,
) {
  if (!innerSpans.length) return false;
  if (!innerSpans.every(span => span.unit !== primaryUnit && !!span.perHour === perHour)) return false;
  let cursor = 0;
  for (const span of innerSpans) {
    if (!FILLER_RE.test(inner.slice(cursor, span.start))) return false;
    cursor = span.end;
    if (expectedPerUnit) {
      const tail = inner.slice(cursor);
      if (tail.toLowerCase().startsWith(expectedPerUnit.toLowerCase())) cursor += expectedPerUnit.length;
    }
  }
  return FILLER_RE.test(inner.slice(cursor));
}

export function matchLeadingDistanceEquivalent(
  text: string,
  primaryUnit: DistanceUnit,
  perHour = false,
  expectedPerUnit?: string,
): number {
  const trimmed = text.trimStart();
  const openChar = trimmed[0];
  if (openChar !== "(" && openChar !== "[") return 0;
  const openIdx = text.indexOf(openChar);
  const closeChar = openChar === "(" ? ")" : "]";
  const closeIdx = text.indexOf(closeChar, openIdx + 1);
  if (closeIdx < 0) return 0;
  const inner = text.slice(openIdx + 1, closeIdx);
  if (inner.includes(openChar)) return 0;
  const innerSpans = mergeDistanceRanges(inner, findDistanceAtoms(inner));
  if (!isPureDistanceEquivalent(inner, innerSpans, primaryUnit, perHour, expectedPerUnit)) return 0;
  return closeIdx + 1;
}

/** Detects distances and speeds in miles or kilometers, collapsing paired metric/imperial conversions. */
export function findDistances(text: string): DistanceMatch[] {
  if (!/\d/.test(text)) return [];
  const ranged = mergeDistanceRanges(text, findDistanceAtoms(text));
  if (!ranged.length) return [];

  // Skip explicit unit-conversion equations like `1 mi = 1.61 km`.
  const skipped = new Set<number>();
  for (let i = 0; i < ranged.length - 1; i++) {
    if (
      ranged[i].unit !== ranged[i + 1].unit &&
      !!ranged[i].perHour === !!ranged[i + 1].perHour &&
      /^\s*=\s*$/.test(text.slice(ranged[i].end, ranged[i + 1].start))
    ) {
      skipped.add(i);
      skipped.add(i + 1);
    }
  }
  const spans = ranged.filter((_, i) => !skipped.has(i));
  const result: DistanceMatch[] = [];

  for (let i = 0; i < spans.length; i++) {
    const current: DistanceMatch = { ...spans[i] };

    // 1. Absorb bracketed equivalents immediately after the distance, e.g. `12 km (~7.5 mi)` or `10 km/day (~6.2 mi/day)`.
    let afterPerUnit = "";
    let tailStart = current.end;
    if (!current.perHour) {
      const perMatch = DIST_PER_UNIT_RE.exec(text.slice(current.end));
      if (perMatch) {
        const afterUnitConsumed = matchLeadingDistanceEquivalent(
          text.slice(current.end + perMatch[1].length),
          current.unit,
          false,
          perMatch[1],
        );
        if (afterUnitConsumed > 0) {
          afterPerUnit = perMatch[1];
          tailStart = current.end + perMatch[1].length;
        }
      }
    }
    const bracketConsumed = matchLeadingDistanceEquivalent(
      text.slice(tailStart),
      current.unit,
      !!current.perHour,
      afterPerUnit || undefined,
    );
    if (bracketConsumed > 0) {
      const end = tailStart + bracketConsumed;
      while (i + 1 < spans.length && spans[i + 1].end <= end) i++;
      current.end = end;
      current.raw = text.slice(current.start, end);
      if (afterPerUnit) current.perUnit = afterPerUnit;
      current.collapsed = true;
      result.push(current);
      continue;
    }

    // 2. Absorb slash-separated equivalents in the other unit, e.g. `12 km / 7.5 mi`.
    const seen = new Set<DistanceUnit>([current.unit]);
    while (i + 1 < spans.length) {
      const next = spans[i + 1];
      if (!/^\s*\/\s*$/.test(text.slice(current.end, next.start))) break;
      if (seen.has(next.unit) || !!next.perHour !== !!current.perHour) break;
      seen.add(next.unit);
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      current.collapsed = true;
      i++;
    }

    result.push(current);
  }

  return result;
}

function findTemperatureAtoms(text: string, relaxed = false): TemperatureMatch[] {
  const atoms: TemperatureMatch[] = [];
  const re = relaxed ? TEMP_EQUIV_ATOM_RE : TEMP_ATOM_RE;
  re.lastIndex = 0;
  for (const match of text.matchAll(re)) {
    const g = match.groups!;
    const magnitude = parseNumber(g.num);
    if (!Number.isFinite(magnitude)) continue;
    const rawUnit = relaxed ? (g.unit ?? g.wordUnit ?? g.fullUnit) : (g.degUnit ?? g.wordUnit ?? g.fullUnit);
    if (!rawUnit) continue;
    const negative = g.sign === "-" || g.sign === "−";
    const value = negative ? -magnitude : magnitude;
    const start = match.index;
    const end = start + match[0].length;
    const precision = hasFraction(g.num) ? 1 : 0;
    atoms.push({
      kind: "temperature",
      start,
      end,
      raw: text.slice(start, end),
      value: value === 0 ? 0 : value,
      unit: parseTemperatureUnit(rawUnit),
      precision,
      ...(g.approx && { prefix: g.approx }),
    });
  }
  return atoms;
}

function mergeTemperatureRanges(text: string, atoms: TemperatureMatch[]): TemperatureMatch[] {
  const spans: TemperatureMatch[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const current = { ...atoms[i] };
    const next = atoms[i + 1];
    if (
      next &&
      next.unit === current.unit &&
      next.value >= current.value &&
      RANGE_SEP_RE.test(text.slice(current.end, next.start))
    ) {
      current.max = next.value;
      current.precision = Math.max(current.precision, next.precision);
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      i++;
      spans.push(current);
      continue;
    }
    if (current.max === undefined) {
      const prevEnd = spans.at(-1)?.end ?? 0;
      const before = text.slice(prevEnd, current.start);
      const left = TEMP_BARE_LEFT_RE.exec(before);
      if (left?.groups && isBareRange(before, left)) {
        const magnitude = parseNumber(left.groups.num);
        if (Number.isFinite(magnitude)) {
          const negative = left.groups.sign === "-" || left.groups.sign === "−";
          const lower = negative ? -magnitude : magnitude;
          if (lower <= current.value) {
            current.max = current.value;
            current.value = lower === 0 ? 0 : lower;
            current.precision = Math.max(current.precision, hasFraction(left.groups.num) ? 1 : 0);
            current.start -= left[0].length;
            if (left.groups.approx) current.prefix = left.groups.approx.trim();
            current.raw = text.slice(current.start, current.end);
          }
        }
      }
    }
    spans.push(current);
  }
  return spans;
}

function isPureTemperatureEquivalent(inner: string, innerSpans: TemperatureMatch[], primaryUnit: TemperatureUnit) {
  if (!innerSpans.length) return false;
  if (!innerSpans.every(span => span.unit !== primaryUnit)) return false;
  let cursor = 0;
  for (const span of innerSpans) {
    if (!FILLER_RE.test(inner.slice(cursor, span.start))) return false;
    cursor = span.end;
  }
  return FILLER_RE.test(inner.slice(cursor));
}

export function matchLeadingTemperatureEquivalent(text: string, primaryUnit: TemperatureUnit): number {
  const trimmed = text.trimStart();
  const openChar = trimmed[0];
  if (openChar !== "(" && openChar !== "[") return 0;
  const openIdx = text.indexOf(openChar);
  const closeChar = openChar === "(" ? ")" : "]";
  const closeIdx = text.indexOf(closeChar, openIdx + 1);
  if (closeIdx < 0) return 0;
  const inner = text.slice(openIdx + 1, closeIdx);
  if (inner.includes(openChar)) return 0;
  const innerSpans = mergeTemperatureRanges(inner, findTemperatureAtoms(inner, true));
  if (!isPureTemperatureEquivalent(inner, innerSpans, primaryUnit)) return 0;
  return closeIdx + 1;
}

/** Detects temperatures in °F or °C, collapsing paired °F/°C conversions while keeping same-unit highs/lows separate. */
export function findTemperatures(text: string): TemperatureMatch[] {
  if (!/\d/.test(text)) return [];
  const ranged = mergeTemperatureRanges(text, findTemperatureAtoms(text, false));
  if (!ranged.length) return [];

  // Skip explicit equations like `0°C = 32°F`.
  const skipped = new Set<number>();
  for (let i = 0; i < ranged.length - 1; i++) {
    if (ranged[i].unit !== ranged[i + 1].unit && /^\s*=\s*$/.test(text.slice(ranged[i].end, ranged[i + 1].start))) {
      skipped.add(i);
      skipped.add(i + 1);
    }
  }
  const spans = ranged.filter((_, i) => !skipped.has(i));
  const result: TemperatureMatch[] = [];

  for (let i = 0; i < spans.length; i++) {
    const current: TemperatureMatch = { ...spans[i] };

    // 1. Absorb bracketed equivalents immediately after the temperature, e.g. `22°C (72°F)` or `18–24°C (64–75F)`.
    const bracketConsumed = matchLeadingTemperatureEquivalent(text.slice(current.end), current.unit);
    if (bracketConsumed > 0) {
      const end = current.end + bracketConsumed;
      while (i + 1 < spans.length && spans[i + 1].end <= end) i++;
      current.end = end;
      current.raw = text.slice(current.start, end);
      current.collapsed = true;
      result.push(current);
      continue;
    }

    // 2. Absorb slash-separated equivalents in the other temperature unit, e.g. `22°C / 72°F` or `22°C / 72F`.
    // Same-unit pairs like `24°C / 12°C` (high/low) stay separate.
    const seen = new Set<TemperatureUnit>([current.unit]);
    while (i + 1 < spans.length) {
      const next = spans[i + 1];
      if (!/^\s*\/\s*$/.test(text.slice(current.end, next.start))) break;
      if (seen.has(next.unit)) break;
      seen.add(next.unit);
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      current.collapsed = true;
      i++;
    }
    if (!current.collapsed) {
      const slashTail = text.slice(current.end);
      const slashMatch = /^(\s*\/\s*)/.exec(slashTail);
      if (slashMatch) {
        const afterSlash = slashTail.slice(slashMatch[1].length);
        const relaxed = mergeTemperatureRanges(afterSlash, findTemperatureAtoms(afterSlash, true));
        const first = relaxed[0];
        if (first && first.start === 0 && first.unit !== current.unit) {
          const end = current.end + slashMatch[1].length + first.end;
          while (i + 1 < spans.length && spans[i + 1].end <= end) i++;
          current.end = end;
          current.raw = text.slice(current.start, end);
          current.collapsed = true;
        }
      }
    }

    result.push(current);
  }

  return result;
}

function to12HourMinutes(hour: number, minute: number, pm: boolean): number {
  const h24 = (hour % 12) + (pm ? 12 : 0);
  return h24 * 60 + minute;
}

function findTimeAtoms(text: string): TimeMatch[] {
  const atoms: TimeMatch[] = [];
  TIME_12_ATOM_RE.lastIndex = 0;
  for (const match of text.matchAll(TIME_12_ATOM_RE)) {
    const g = match.groups!;
    const hour = Number(g.hour);
    const minute = g.min ? Number(g.min) : 0;
    const pm = g.meridiem.toLowerCase().startsWith("p");
    const start = match.index;
    const end = start + match[0].length;
    atoms.push({
      kind: "timeFormat",
      start,
      end,
      raw: text.slice(start, end),
      minutes: to12HourMinutes(hour, minute, pm),
      unit: "12h",
      ...(g.approx && { prefix: g.approx }),
    });
  }
  TIME_24_ATOM_RE.lastIndex = 0;
  for (const match of text.matchAll(TIME_24_ATOM_RE)) {
    const g = match.groups!;
    const hour = Number(g.hour);
    const minute = Number(g.min);
    if (hour === 24 && minute !== 0) continue;
    const start = match.index;
    const end = start + match[0].length;
    if (atoms.some(a => start < a.end && end > a.start)) continue;
    atoms.push({
      kind: "timeFormat",
      start,
      end,
      raw: text.slice(start, end),
      minutes: hour * 60 + minute,
      unit: "24h",
      ...(g.approx && { prefix: g.approx }),
    });
  }
  atoms.sort((a, b) => a.start - b.start || b.end - a.end);
  return atoms;
}

function mergeTimeRanges(text: string, atoms: TimeMatch[]): TimeMatch[] {
  const spans: TimeMatch[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const current = { ...atoms[i] };
    const next = atoms[i + 1];
    if (next && next.unit === current.unit && RANGE_SEP_RE.test(text.slice(current.end, next.start))) {
      current.endMinutes = next.minutes;
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      i++;
      spans.push(current);
      continue;
    }
    if (current.endMinutes === undefined) {
      const prevEnd = spans.at(-1)?.end ?? 0;
      const before = text.slice(prevEnd, current.start);
      if (current.unit === "12h") {
        const left = TIME_12_BARE_LEFT_RE.exec(before);
        if (left?.groups && isBareRange(before, left)) {
          const hour = Number(left.groups.hour);
          const minute = left.groups.min ? Number(left.groups.min) : 0;
          const pm = current.minutes >= 720;
          const startMinutes = to12HourMinutes(hour, minute, pm);
          if (startMinutes < current.minutes) {
            current.endMinutes = current.minutes;
            current.minutes = startMinutes;
            current.start -= left[0].length;
            if (left.groups.approx) current.prefix = left.groups.approx.trim();
            current.raw = text.slice(current.start, current.end);
          }
        }
      } else {
        const left = TIME_24_BARE_LEFT_RE.exec(before);
        if (left?.groups && isBareRange(before, left)) {
          const startMinutes = Number(left.groups.hour) * 60 + Number(left.groups.min);
          if (startMinutes < current.minutes) {
            current.endMinutes = current.minutes;
            current.minutes = startMinutes;
            current.start -= left[0].length;
            if (left.groups.approx) current.prefix = left.groups.approx.trim();
            current.raw = text.slice(current.start, current.end);
          }
        }
      }
    }
    spans.push(current);
  }
  return spans;
}

function isPureTimeEquivalent(inner: string, innerSpans: TimeMatch[], primaryUnit: TimeFormat) {
  if (!innerSpans.length) return false;
  if (!innerSpans.every(span => span.unit !== primaryUnit)) return false;
  let cursor = 0;
  for (const span of innerSpans) {
    if (!FILLER_RE.test(inner.slice(cursor, span.start))) return false;
    cursor = span.end;
  }
  return FILLER_RE.test(inner.slice(cursor));
}

export function matchLeadingTimeEquivalent(text: string, primaryUnit: TimeFormat): number {
  const trimmed = text.trimStart();
  const openChar = trimmed[0];
  if (openChar !== "(" && openChar !== "[") return 0;
  const openIdx = text.indexOf(openChar);
  const closeChar = openChar === "(" ? ")" : "]";
  const closeIdx = text.indexOf(closeChar, openIdx + 1);
  if (closeIdx < 0) return 0;
  const inner = text.slice(openIdx + 1, closeIdx);
  if (inner.includes(openChar)) return 0;
  const innerSpans = mergeTimeRanges(inner, findTimeAtoms(inner));
  if (!isPureTimeEquivalent(inner, innerSpans, primaryUnit)) return 0;
  return closeIdx + 1;
}

/** Detects 12-hour and 24-hour clock times and ranges, collapsing paired 12h/24h conversions. */
export function findTimes(text: string): TimeMatch[] {
  if (!/\d/.test(text)) return [];
  const ranged = mergeTimeRanges(text, findTimeAtoms(text));
  if (!ranged.length) return [];

  // Skip explicit equations like `14:00 = 2:00 PM`.
  const skipped = new Set<number>();
  for (let i = 0; i < ranged.length - 1; i++) {
    if (ranged[i].unit !== ranged[i + 1].unit && /^\s*=\s*$/.test(text.slice(ranged[i].end, ranged[i + 1].start))) {
      skipped.add(i);
      skipped.add(i + 1);
    }
  }
  const spans = ranged.filter((_, i) => !skipped.has(i));
  const result: TimeMatch[] = [];

  for (let i = 0; i < spans.length; i++) {
    const current: TimeMatch = { ...spans[i] };

    // 1. Absorb bracketed equivalents immediately after the time, e.g. `14:30 (2:30 PM)` or `09:00–17:00 (9:00 AM–5:00 PM)`.
    const bracketConsumed = matchLeadingTimeEquivalent(text.slice(current.end), current.unit);
    if (bracketConsumed > 0) {
      const end = current.end + bracketConsumed;
      while (i + 1 < spans.length && spans[i + 1].end <= end) i++;
      current.end = end;
      current.raw = text.slice(current.start, end);
      current.collapsed = true;
      result.push(current);
      continue;
    }

    // 2. Absorb slash-separated equivalents in the other format, e.g. `14:30 / 2:30 PM`.
    // Same-format pairs like `10:00 / 14:00` stay separate.
    const seen = new Set<TimeFormat>([current.unit]);
    while (i + 1 < spans.length) {
      const next = spans[i + 1];
      if (!/^\s*\/\s*$/.test(text.slice(current.end, next.start))) break;
      if (seen.has(next.unit)) break;
      seen.add(next.unit);
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      current.collapsed = true;
      i++;
    }

    result.push(current);
  }

  return result;
}

/** Detects currencies, distances/speeds, temperatures, and clock times in plain text without overlapping spans. */
export function findUnits(text: string): UnitMatch[] {
  if (!/\d/.test(text)) return [];
  const all: UnitMatch[] = [
    ...findCurrencies(text).map(m => ({ ...m, kind: "currency" as const })),
    ...findDistances(text),
    ...findTemperatures(text),
    ...findTimes(text),
  ];
  if (all.length <= 1) return all;
  const priority = { currency: 0, temperature: 1, distance: 2, timeFormat: 3 } as const;
  all.sort((a, b) => a.start - b.start || priority[a.kind] - priority[b.kind] || b.end - a.end);
  const merged: UnitMatch[] = [];
  let cursor = 0;
  for (const item of all) {
    if (item.start < cursor) continue;
    merged.push(item);
    cursor = item.end;
  }
  return merged;
}

/** Checks whether `text` starts with a bracketed equivalent for a bold/italic unit match (e.g. `**12 km** (7.5 mi)`). */
export function matchLeadingUnitEquivalent(text: string, match: UnitMatch): number {
  if (match.kind === "currency") return matchLeadingEquivalent(text, match.currency, match.unit);
  if (match.kind === "distance") return matchLeadingDistanceEquivalent(text, match.unit, !!match.perHour, match.perUnit);
  if (match.kind === "temperature") return matchLeadingTemperatureEquivalent(text, match.unit);
  return matchLeadingTimeEquivalent(text, match.unit);
}

export function convertDistance(value: number, from: DistanceUnit, to: DistanceUnit): number {
  if (from === to) return value;
  return from === "mi" ? value * KM_PER_MILE : value / KM_PER_MILE;
}

function formatDistanceNumber(value: number, perHour: boolean): string {
  const abs = Math.abs(value);
  const digits = perHour ? (abs >= 10 ? 0 : 1) : abs >= 50 ? 0 : abs < 0.1 && abs > 0 ? 2 : 1;
  const rounded = Number(value.toFixed(digits));
  return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function formatDistanceRange(
  value: number,
  unit: DistanceUnit,
  max?: number,
  prefix?: string,
  perHour = false,
  perUnit?: string,
): string {
  const label = perHour ? (unit === "mi" ? "mph" : "km/h") : unit;
  const low = formatDistanceNumber(value, perHour);
  const body = max !== undefined ? `${low}–${formatDistanceNumber(max, perHour)}` : low;
  return `${prefix ?? ""}${body} ${label}${perUnit ?? ""}`;
}

export function displayDistanceMatch(match: DistanceMatch, preferred: DistanceUnit | "" | undefined): string {
  if (!preferred) return match.raw;
  const low = convertDistance(match.value, match.unit, preferred);
  const high = match.max !== undefined ? convertDistance(match.max, match.unit, preferred) : undefined;
  return formatDistanceRange(low, preferred, high, match.prefix, !!match.perHour, match.perUnit);
}

export function tooltipDistances(
  match: Pick<DistanceMatch, "value" | "max" | "unit" | "perHour" | "prefix" | "perUnit">,
): { code: DistanceUnit; text: string }[] {
  return distanceUnits.map(code => {
    const low = convertDistance(match.value, match.unit, code);
    const high = match.max !== undefined ? convertDistance(match.max, match.unit, code) : undefined;
    return { code, text: formatDistanceRange(low, code, high, match.prefix, !!match.perHour, match.perUnit) };
  });
}

export function convertTemperature(value: number, from: TemperatureUnit, to: TemperatureUnit): number {
  if (from === to) return value;
  return from === "C" ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9;
}

function formatTemperatureNumber(value: number, precision: number): string {
  const digits = precision > 0 ? 1 : 0;
  const rounded = Number(value.toFixed(digits));
  return (rounded === 0 ? 0 : rounded).toLocaleString("en-US", { maximumFractionDigits: digits });
}

export function formatTemperatureRange(
  value: number,
  unit: TemperatureUnit,
  max?: number,
  prefix?: string,
  precision = 0,
): string {
  const low = formatTemperatureNumber(value, precision);
  const body = max !== undefined ? `${low}–${formatTemperatureNumber(max, precision)}` : low;
  return `${prefix ?? ""}${body}°${unit}`;
}

export function displayTemperatureMatch(match: TemperatureMatch, preferred: TemperatureUnit | "" | undefined): string {
  if (!preferred) return match.raw;
  const low = convertTemperature(match.value, match.unit, preferred);
  const high = match.max !== undefined ? convertTemperature(match.max, match.unit, preferred) : undefined;
  return formatTemperatureRange(low, preferred, high, match.prefix, match.precision);
}

export function tooltipTemperatures(
  match: Pick<TemperatureMatch, "value" | "max" | "unit" | "precision" | "prefix">,
): { code: TemperatureUnit; text: string }[] {
  return temperatureUnits.map(code => {
    const low = convertTemperature(match.value, match.unit, code);
    const high = match.max !== undefined ? convertTemperature(match.max, match.unit, code) : undefined;
    return { code, text: formatTemperatureRange(low, code, high, match.prefix, match.precision) };
  });
}

export function formatClockTime(hours: number, minutes: number, format: TimeFormat): string {
  const mm = String(minutes).padStart(2, "0");
  if (format === "24h") return `${String(hours).padStart(2, "0")}:${mm}`;
  const h24 = hours % 24;
  const h12 = h24 % 12 || 12;
  return `${h12}:${mm} ${h24 >= 12 ? "PM" : "AM"}`;
}

function formatMinutesAsClock(total: number, format: TimeFormat): string {
  return formatClockTime(Math.floor(total / 60), total % 60, format);
}

/** Formats a structured `HH:mm` (or `H:mm`) clock string in the preferred format, or returns it unchanged when unset. */
export function formatClock(time: string | undefined, format: TimeFormat | "" | undefined): string {
  if (!time) return "";
  if (!format) return time;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time.trim());
  if (!match) return time;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || (hours === 24 && minutes !== 0)) return time;
  return formatClockTime(hours, minutes, format);
}

/** Converts clock times inside a short structured string (such as opening hours or warnings) to the preferred format. */
export function formatClockText(text: string, format: TimeFormat | "" | undefined): string {
  if (!format || !/\d/.test(text)) return text;
  const matches = findTimes(text);
  if (!matches.length) return text;
  let result = "";
  let cursor = 0;
  for (const match of matches) {
    if (match.start > cursor) result += text.slice(cursor, match.start);
    result += displayTimeMatch(match, format);
    cursor = match.end;
  }
  if (cursor < text.length) result += text.slice(cursor);
  return result;
}

export function formatTimeRange(
  minutes: number,
  format: TimeFormat,
  endMinutes?: number,
  prefix?: string,
): string {
  const start = formatMinutesAsClock(minutes, format);
  const body = endMinutes !== undefined ? `${start}–${formatMinutesAsClock(endMinutes, format)}` : start;
  return `${prefix ?? ""}${body}`;
}

export function displayTimeMatch(match: TimeMatch, preferred: TimeFormat | "" | undefined): string {
  if (!preferred) return match.raw;
  return formatTimeRange(match.minutes, preferred, match.endMinutes, match.prefix);
}

export function tooltipTimes(
  match: Pick<TimeMatch, "minutes" | "endMinutes" | "prefix">,
): { code: TimeFormat; text: string }[] {
  return timeFormats.map(code => ({
    code,
    text: formatTimeRange(match.minutes, code, match.endMinutes, match.prefix),
  }));
}

/** Checks which unit kinds appear across structured list fields, extras, and notes. */
export function listUnitKinds(lists: readonly List[]): {
  currency: boolean;
  distance: boolean;
  temperature: boolean;
  timeFormat: boolean;
} {
  let currency = false;
  let distance = false;
  let temperature = false;
  let timeFormat = false;
  for (const list of lists) {
    for (const item of list.items) {
      if (item.price !== undefined || item.pricePerPerson !== undefined) currency = true;
      if (
        item.open ||
        item.details?.hours ||
        item.details?.checkIn ||
        item.details?.checkOut ||
        item.details?.starts ||
        item.plans?.some(plan => plan.time || plan.endTime)
      ) {
        timeFormat = true;
      }
      const texts: string[] = [];
      if (item.note) texts.push(item.note);
      if (item.extras) {
        for (const [label, value] of item.extras) texts.push(label ? `${label}: ${value}` : value);
      }
      for (const text of texts) {
        if (!/\d/.test(text)) continue;
        for (const match of findUnits(text)) {
          if (match.kind === "currency") currency = true;
          else if (match.kind === "distance") distance = true;
          else if (match.kind === "temperature") temperature = true;
          else timeFormat = true;
        }
      }
      if (currency && distance && temperature && timeFormat) return { currency, distance, temperature, timeFormat };
    }
  }
  return { currency, distance, temperature, timeFormat };
}

export { displayCurrencyMatch };
