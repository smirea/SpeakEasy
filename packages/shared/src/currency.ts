import { convert, currencyOptions, formatPrice, type List, type Rates } from "./trip.ts";

export type CurrencyMatch = {
  /** Inclusive start offset in the input string. */
  start: number;
  /** Exclusive end offset in the input string. */
  end: number;
  /** Exact matched text from the source string (including any collapsed equivalent conversion). */
  raw: string;
  /** Primary numeric amount in `currency`. */
  amount: number;
  /** Upper bound when the match is a range (e.g. `$80–$120` or `$80–120`). */
  max?: number;
  /** ISO 4217 currency code of the primary value. */
  currency: string;
  /** Leading modifier preserved when converting (`~`, `≈`, `+`, `-`). */
  prefix?: string;
  /** Trailing per-unit suffix absorbed only when deduplicating paired unit conversions like `3,550 MXN/pp (~$178/pp)`. */
  unit?: string;
  /** True when the match collapsed a multi-currency equivalent (e.g. `MXN 10,650 (~$533)`). */
  collapsed?: boolean;
};

const PREFIX_SYMBOLS: Record<string, string> = {
  USD$: "USD",
  CAD$: "CAD",
  AUD$: "AUD",
  MXN$: "MXN",
  Mex$: "MXN",
  NZD$: "NZD",
  HKD$: "HKD",
  "RMB¥": "CNY",
  US$: "USD",
  CA$: "CAD",
  AU$: "AUD",
  MX$: "MXN",
  NZ$: "NZD",
  HK$: "HKD",
  SG$: "SGD",
  "CN¥": "CNY",
  "JP¥": "JPY",
  A$: "AUD",
  C$: "CAD",
  S$: "SGD",
  R$: "BRL",
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "₹": "INR",
  "₩": "KRW",
  "₪": "ILS",
  "₱": "PHP",
  "฿": "THB",
  "₺": "TRY",
};

const SUFFIX_SYMBOLS: Record<string, string> = {
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "zł": "PLN",
  "Kč": "CZK",
  Ft: "HUF",
};

// All 30 ECB/Frankfurter currencies plus RMB alias. TRY and PHP stay suffix-only to avoid "TRY 2" / "PHP 8.3" false positives.
const PREFIX_CODES = new Set([
  "USD", "EUR", "GBP", "MXN", "RON", "JPY", "CAD", "AUD", "CHF", "CNY", "RMB",
  "BRL", "INR", "KRW", "THB", "PLN", "CZK", "SEK", "NOK", "DKK", "HKD", "SGD",
  "NZD", "ZAR", "HUF", "ILS", "IDR", "MYR", "ISK",
]);

const SUFFIX_CODES = new Set([...PREFIX_CODES, "TRY", "PHP"]);

const DOLLAR_OVERRIDE = new Set(["USD", "MXN", "CAD", "AUD", "NZD", "HKD", "SGD"]);
const UNSUPPORTED_DOLLAR_CODES = new Set([
  "ARS", "CLP", "COP", "TWD", "UYU", "DOP", "BBD", "JMD", "TTD", "NAD", "FJD",
  "BMD", "BSD", "BZD", "GYD", "KYD", "LRD", "SBD", "SRD", "XCD", "ZWL",
]);
const YEN_OVERRIDE = new Set(["JPY", "CNY", "RMB"]);

const CODE_ALIAS: Record<string, string> = { RMB: "CNY" };

const SUFFIX_WORDS: [RegExp, string][] = [
  [/^canadian\s+dollars?$/i, "CAD"],
  [/^australian\s+dollars?$/i, "AUD"],
  [/^new\s+zealand\s+dollars?$/i, "NZD"],
  [/^hong\s+kong\s+dollars?$/i, "HKD"],
  [/^singapore\s+dollars?$/i, "SGD"],
  [/^us\s+dollars?$/i, "USD"],
  [/^mexican\s+pesos?$/i, "MXN"],
  [/^dollars?$/i, "USD"],
  [/^euros?$/i, "EUR"],
  [/^lei$/i, "RON"],
  [/^yen$/i, "JPY"],
];

const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{2})?(?!\d)|\d+(?:\.\d+|,\d{2}(?!\d))?)`;
const MAG = String.raw`([kK]|M|B)?`;
const PREFIX_SYM_ALT = Object.keys(PREFIX_SYMBOLS)
  .sort((a, b) => b.length - a.length)
  .map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const PREFIX_CODE_ALT = [...PREFIX_CODES].join("|");
const SUFFIX_CODE_ALT = [...SUFFIX_CODES].join("|");
const SUFFIX_WORD_ALT = String.raw`(?:(?:Canadian|Australian|New\s+Zealand|Hong\s+Kong|Singapore|US)\s+dollars?|Mexican\s+pesos?|dollars?|euros?|lei|yen)`;
const SUFFIX_SYM_ALT = String.raw`€|£|¥|zł|Kč|Ft`;

// Single combined regex finds atomic prefix- or suffix-formatted prices in one pass.
const ATOM_RE = new RegExp(
  // Group 1: prefix-form (symbol or ISO code before number)
  String.raw`(?:(?<![\p{L}\d])(?:(?<pApprox>[~≈])\s*|(?<=^|[\s([{"'“‘—–])(?<pSign>[+-]))?(?:(?<pSym>${PREFIX_SYM_ALT})\s*(?<pInnerA>[~≈])?\s*|(?<pCode>${PREFIX_CODE_ALT})\s+(?<pInnerB>[~≈])?\s*)(?<pNum>${NUM})(?<pMag>${MAG})(?:\s+(?<pTail>[A-Z]{3})(?![\p{L}\d]))?(?![\p{L}\d])(?!\.\d))` +
    "|" +
    // Group 2: suffix-form (number followed by symbol, ISO code, or explicit currency word)
    String.raw`(?:(?<![\p{L}\d.])(?:(?<sApprox>[~≈])\s*|(?<=^|[\s([{"'“‘—–])(?<sSign>[+-]))?(?<sNum>${NUM})(?<sMag>${MAG})(?:\s*(?<sSym>${SUFFIX_SYM_ALT})|\s+(?<sCode>${SUFFIX_CODE_ALT})|\s+(?<sWord>${SUFFIX_WORD_ALT}))(?![\p{L}\d]))`,
  "gu",
);

const BARE_RIGHT_RE = new RegExp(
  String.raw`^(?:(?:\s*[–—]\s*|-|\s+to\s+)(?<num>${NUM})(?<mag>${MAG}))(?![\p{L}\d])(?!\.\d)`,
  "u",
);

const BARE_LEFT_RE = new RegExp(
  String.raw`(?<![\p{L}\d.])(?<approx>[~≈]\s*)?(?<num>${NUM})(?<mag>${MAG})(?:\s*[–—]\s*|-)$`,
  "u",
);

const RANGE_SEP_RE = /^\s*(?:[–—-]|\bto\b)\s*$/i;
const UNIT_RE = /^(\/(?:pp|kg|night|day|person|adult|hr|hour|mo|month|wk|week|yr|year|ea|each)\b)/i;
const FILLER_RE = /^[\s~≈=/,·;|]*(?:(?:approx\.?|about|around|est\.?|roughly|or)\b[\s~≈=/,·;|]*)*$/i;

function normalizeCode(code: string) {
  return CODE_ALIAS[code] ?? code;
}

function parseNumber(raw: string, mag?: string) {
  let normalized: string;
  if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d{2})?$/.test(raw)) {
    normalized = raw.replaceAll(".", "").replace(",", ".");
  } else if (/^\d+,\d{2}$/.test(raw)) {
    normalized = raw.replace(",", ".");
  } else {
    normalized = raw.replaceAll(",", "");
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) return NaN;
  if (!mag) return value;
  const factor = mag === "k" || mag === "K" ? 1e3 : mag === "M" ? 1e6 : 1e9;
  return value * factor;
}

function suffixWordCode(word: string) {
  for (const [pattern, code] of SUFFIX_WORDS) {
    if (pattern.test(word)) return code;
  }
  return undefined;
}

type Atom = CurrencyMatch & { style: "prefix" | "suffix" };

function findAtoms(text: string): Atom[] {
  const atoms: Atom[] = [];
  ATOM_RE.lastIndex = 0;
  for (const match of text.matchAll(ATOM_RE)) {
    const g = match.groups!;
    const start = match.index;
    let end = start + match[0].length;
    if (g.pNum !== undefined) {
      const amount = parseNumber(g.pNum, g.pMag);
      if (!Number.isFinite(amount)) continue;
      let currency = g.pSym ? PREFIX_SYMBOLS[g.pSym] : normalizeCode(g.pCode!);
      const tail = g.pTail;
      if (tail) {
        if (g.pSym === "$" && DOLLAR_OVERRIDE.has(tail)) {
          currency = normalizeCode(tail);
        } else if (g.pSym === "$" && UNSUPPORTED_DOLLAR_CODES.has(tail)) {
          // Avoid mislabeling unsupported dollar currencies like `$500 COP` as USD.
          continue;
        } else if (g.pSym === "¥" && YEN_OVERRIDE.has(tail)) {
          currency = normalizeCode(tail);
        } else {
          // Tail was an unrelated uppercase acronym (e.g. `$500 VIP` or `$500 RT`); don't consume it.
          const tailOffset = match[0].lastIndexOf(tail);
          end = start + match[0].slice(0, tailOffset).trimEnd().length;
        }
      }
      const prefix = g.pApprox ?? g.pSign ?? g.pInnerA ?? g.pInnerB;
      atoms.push({ start, end, raw: text.slice(start, end), amount, currency, prefix, style: "prefix" });
    } else if (g.sNum !== undefined) {
      const amount = parseNumber(g.sNum, g.sMag);
      if (!Number.isFinite(amount)) continue;
      const currency = g.sSym
        ? SUFFIX_SYMBOLS[g.sSym]
        : g.sCode
          ? normalizeCode(g.sCode)
          : suffixWordCode(g.sWord!);
      if (!currency) continue;
      const prefix = g.sApprox ?? g.sSign;
      atoms.push({ start, end, raw: text.slice(start, end), amount, currency, prefix, style: "suffix" });
    }
  }
  return atoms;
}

function mergeRanges(text: string, atoms: Atom[]): Atom[] {
  const spans: Atom[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const current = { ...atoms[i] };
    const next = atoms[i + 1];
    // Two explicit same-currency atoms separated by a range dash / "to" (e.g. `~$560 – ~$616`),
    // or a bare `$` range disambiguated by a trailing dollar-family code (e.g. `$1,500–2,000 MXN`).
    const sameOrDisambiguated =
      next &&
      (next.currency === current.currency ||
        (current.currency === "USD" &&
          /(?:^|[~≈+\-\s])\$/.test(current.raw) &&
          !/(?:US|USD)\$/.test(current.raw) &&
          DOLLAR_OVERRIDE.has(next.currency)));
    if (
      next &&
      sameOrDisambiguated &&
      next.amount >= current.amount &&
      RANGE_SEP_RE.test(text.slice(current.end, next.start))
    ) {
      current.currency = next.currency;
      current.max = next.amount;
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      i++;
      spans.push(current);
      continue;
    }
    // Prefix-only range (e.g. `$80–120`, `MXN 1,500–2,400`, `$1.5k–2k`).
    if (current.style === "prefix") {
      const after = text.slice(current.end, next ? next.start : text.length);
      const right = BARE_RIGHT_RE.exec(after);
      if (right?.groups) {
        const upper = parseNumber(right.groups.num, right.groups.mag);
        if (Number.isFinite(upper) && upper >= current.amount) {
          current.max = upper;
          current.end += right[0].length;
          current.raw = text.slice(current.start, current.end);
        }
      }
    }
    // Suffix-only range (e.g. `50–80 EUR`, `1,500–2,400 MXN`).
    if (current.style === "suffix" && current.max === undefined && current.prefix !== "+" && current.prefix !== "-") {
      const prevEnd = spans.at(-1)?.end ?? 0;
      const before = text.slice(prevEnd, current.start);
      const left = BARE_LEFT_RE.exec(before);
      if (left?.groups) {
        const lower = parseNumber(left.groups.num, left.groups.mag);
        if (Number.isFinite(lower) && lower <= current.amount) {
          current.max = current.amount;
          current.amount = lower;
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

function isPureEquivalentContent(inner: string, innerSpans: CurrencyMatch[], primaryCurrency: string, expectedUnit?: string) {
  if (!innerSpans.length) return false;
  if (!innerSpans.some(span => span.currency !== primaryCurrency)) return false;
  let cursor = 0;
  for (const span of innerSpans) {
    if (!FILLER_RE.test(inner.slice(cursor, span.start))) return false;
    cursor = span.end;
    if (expectedUnit) {
      const tail = inner.slice(cursor);
      if (tail.toLowerCase().startsWith(expectedUnit.toLowerCase())) cursor += expectedUnit.length;
    }
  }
  return FILLER_RE.test(inner.slice(cursor));
}

/**
 * Checks whether `text` starts with a parenthesized or bracketed currency conversion (e.g. ` (~$533)`)
 * that restates `primaryCurrency` in another currency, returning the consumed prefix length if so.
 */
export function matchLeadingEquivalent(text: string, primaryCurrency: string, expectedUnit?: string): number {
  const open = /^\s*([([ ])/.exec(text);
  if (!open) return 0;
  const openChar = text.trimStart()[0];
  if (openChar !== "(" && openChar !== "[") return 0;
  const openIdx = text.indexOf(openChar);
  const closeChar = openChar === "(" ? ")" : "]";
  const closeIdx = text.indexOf(closeChar, openIdx + 1);
  if (closeIdx < 0) return 0;
  const inner = text.slice(openIdx + 1, closeIdx);
  if (inner.includes(openChar)) return 0;
  const innerSpans = mergeRanges(inner, findAtoms(inner));
  if (!isPureEquivalentContent(inner, innerSpans, primaryCurrency, expectedUnit)) return 0;
  return closeIdx + 1;
}

/** Detects all currency amounts and ranges in plain text, collapsing paired multi-currency conversions. */
export function findCurrencies(text: string): CurrencyMatch[] {
  if (!/\d/.test(text)) return [];
  const ranged = mergeRanges(text, findAtoms(text));
  if (!ranged.length) return [];

  // Skip explicit exchange-rate equations like `19.96 MXN = $1 USD` or `1 EUR = 4.97 RON`.
  const skipped = new Set<number>();
  for (let i = 0; i < ranged.length - 1; i++) {
    if (ranged[i].currency !== ranged[i + 1].currency && /^\s*=\s*$/.test(text.slice(ranged[i].end, ranged[i + 1].start))) {
      skipped.add(i);
      skipped.add(i + 1);
    }
  }
  const spans = ranged.filter((_, i) => !skipped.has(i));
  const result: CurrencyMatch[] = [];

  for (let i = 0; i < spans.length; i++) {
    const current: CurrencyMatch = {
      start: spans[i].start,
      end: spans[i].end,
      raw: spans[i].raw,
      amount: spans[i].amount,
      ...(spans[i].max !== undefined && { max: spans[i].max }),
      currency: spans[i].currency,
      ...(spans[i].prefix && { prefix: spans[i].prefix }),
    };

    // 1. Absorb bracketed equivalents immediately after the price, e.g. `MXN 10,650 (~$533)` or `3,550 MXN/pp (~$178/pp)`.
    let afterUnit = "";
    const unitMatch = UNIT_RE.exec(text.slice(current.end));
    let tailStart = current.end;
    if (unitMatch) {
      const afterUnitConsumed = matchLeadingEquivalent(text.slice(current.end + unitMatch[1].length), current.currency, unitMatch[1]);
      if (afterUnitConsumed > 0) {
        afterUnit = unitMatch[1];
        tailStart = current.end + unitMatch[1].length;
      }
    }
    const bracketConsumed = matchLeadingEquivalent(text.slice(tailStart), current.currency, afterUnit || undefined);
    if (bracketConsumed > 0) {
      const end = tailStart + bracketConsumed;
      while (i + 1 < spans.length && spans[i + 1].end <= end) i++;
      current.end = end;
      current.raw = text.slice(current.start, end);
      if (afterUnit) current.unit = afterUnit;
      current.collapsed = true;
      result.push(current);
      continue;
    }

    // 2. Absorb slash-separated equivalents in different currencies, e.g. `€50 / $54` or `$50 / €46 / MXN 1,000`.
    const seen = new Set([current.currency]);
    while (i + 1 < spans.length) {
      const next = spans[i + 1];
      if (!/^\s*\/\s*$/.test(text.slice(current.end, next.start))) break;
      if (seen.has(next.currency)) break;
      seen.add(next.currency);
      current.end = next.end;
      current.raw = text.slice(current.start, current.end);
      current.collapsed = true;
      i++;
    }

    result.push(current);
  }

  return result;
}

export function formatCurrencyRange(amount: number, currency: string | undefined, max?: number, prefix?: string, unit?: string) {
  const first = formatPrice(amount, currency);
  const body = max !== undefined ? `${first}–${formatPrice(max, currency)}` : first;
  return (prefix ?? "") + body + (unit ?? "");
}

/** Formats a detected price in the viewer's preferred currency, or keeps the original text when unset or unconvertible. */
export function displayCurrencyMatch(match: CurrencyMatch, preferred: string | undefined, rates: Rates | null) {
  if (!preferred || !rates?.rates[match.currency] || !rates.rates[preferred]) return match.raw;
  const low = convert(match.amount, match.currency, preferred, rates);
  const high = match.max !== undefined ? convert(match.max, match.currency, preferred, rates) : undefined;
  return formatCurrencyRange(low.amount, low.currency, high?.amount, match.prefix, match.unit);
}

/** Currencies shown in the hover tooltip: all configured currencies plus the source currency if needed. */
export function tooltipCurrencies(
  lists: readonly List[],
  rates: Rates | null,
  current?: string,
  source?: string,
) {
  const options = currencyOptions(lists, rates, current);
  const clean = source?.trim().toUpperCase();
  if (clean && rates?.rates[clean] && !options.includes(clean)) options.push(clean);
  return options;
}

/** Converts a price match into every tooltip currency for display without labels. */
export function tooltipPrices(
  match: Pick<CurrencyMatch, "amount" | "max" | "currency" | "prefix" | "unit">,
  codes: readonly string[],
  rates: Rates | null,
) {
  if (!rates?.rates[match.currency]) return [];
  return codes
    .filter(code => !!rates.rates[code])
    .map(code => {
      const low = convert(match.amount, match.currency, code, rates);
      const high = match.max !== undefined ? convert(match.max, match.currency, code, rates) : undefined;
      return { code, text: formatCurrencyRange(low.amount, low.currency, high?.amount, match.prefix, match.unit) };
    });
}
