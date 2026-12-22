import {
  displayCurrencyMatch,
  findCurrencies,
  matchLeadingEquivalent,
  type CurrencyMatch,
} from "./currency.ts";
import type { List } from "./trip.ts";

export type DistanceUnit = "mi" | "km";
export type TemperatureUnit = "F" | "C";

export const distanceUnits: readonly DistanceUnit[] = ["mi", "km"];
export const temperatureUnits: readonly TemperatureUnit[] = ["F", "C"];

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

export type UnitMatch =
  | (CurrencyMatch & { kind: "currency" })
  | DistanceMatch
  | TemperatureMatch;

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

/** Detects currencies, distances/speeds, and temperatures in plain text without overlapping spans. */
export function findUnits(text: string): UnitMatch[] {
  if (!/\d/.test(text)) return [];
  const all: UnitMatch[] = [
    ...findCurrencies(text).map(m => ({ ...m, kind: "currency" as const })),
    ...findDistances(text),
    ...findTemperatures(text),
  ];
  if (all.length <= 1) return all;
  const priority = { currency: 0, temperature: 1, distance: 2 } as const;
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
  return matchLeadingTemperatureEquivalent(text, match.unit);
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

/** Checks which unit kinds appear across structured list fields, extras, and notes. */
export function listUnitKinds(lists: readonly List[]): { currency: boolean; distance: boolean; temperature: boolean } {
  let currency = false;
  let distance = false;
  let temperature = false;
  for (const list of lists) {
    for (const item of list.items) {
      if (item.price !== undefined || item.pricePerPerson !== undefined) currency = true;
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
          else temperature = true;
        }
      }
      if (currency && distance && temperature) return { currency, distance, temperature };
    }
  }
  return { currency, distance, temperature };
}

export { displayCurrencyMatch };
