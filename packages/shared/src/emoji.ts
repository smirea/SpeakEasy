import compact from "emojibase-data/en/compact.json";
import emojibaseShortcodes from "emojibase-data/en/shortcodes/emojibase.json";
import githubShortcodes from "emojibase-data/en/shortcodes/github.json";
import iamcalShortcodes from "emojibase-data/en/shortcodes/iamcal.json";
import type { MarkedToken } from "marked";
import { pickerEmoji } from "./identity.ts";
import type { Emoji } from "./index.ts";
import { markdownParser } from "./markdown.ts";
import { walkMarkdownTokens } from "./mentions.ts";

export type EmojiSuggestion =
  | { kind: "custom"; slug: string; key: string }
  | { kind: "standard"; slug: string; emoji: string };

export type ResolvedEmoji =
  | { kind: "custom"; emoji: Emoji }
  | { kind: "standard"; emoji: string; slug: string };

export type EmojiRange =
  | { kind: "custom"; start: number; end: number; emoji: Emoji }
  | { kind: "standard"; start: number; end: number; emoji: string; slug: string };

export type EmojiTrigger = { query: string; start: number; end: number };
export type CompletedEmoji = { start: number; end: number; emoji: string; slug: string };

type StandardEntry = {
  emoji: string;
  slugs: string[];
  tags: string[];
  popular: number;
  index: number;
};

type Catalog = {
  entries: StandardEntry[];
  bySlug: Map<string, string>;
  slugByEmoji: Map<string, string>;
};

type ShortcodeMap = Record<string, string | string[] | undefined>;

const rgiEmoji = /^\p{RGI_Emoji}$/v;
const slugChars = /^[a-z0-9_+-]{1,32}$/i;
const wordChar = /[\p{L}\p{N}_]/u;
// Require a letter/digit/underscore start (or `+1`/`-1`) so emoticons like `:-D`, `:-P`, `:-O` never hijack Enter.
const triggerPattern = /:([+-][0-9]|[a-z0-9_][a-z0-9_+-]{1,31})$/iu;
const preferPrimary: Record<string, string[]> = {
  "1F44D": ["thumbsup", "+1"],
  "1F44E": ["thumbsdown", "-1"],
};

let catalogCache: Catalog | undefined;

function toList(value: string | string[] | undefined): string[] {
  return !value ? [] : Array.isArray(value) ? value : [value];
}

/** Lazy initialization keeps module import side-effect-free for tree-shaking in frame bundles. */
function loadCatalog(): Catalog {
  if (catalogCache) return catalogCache;
  const popularRank = new Map<string, number>(
    pickerEmoji.map((emoji, index) => [emoji.replaceAll("\uFE0F", ""), index]),
  );
  const iamcal = iamcalShortcodes as ShortcodeMap;
  const github = githubShortcodes as ShortcodeMap;
  const cldr = emojibaseShortcodes as ShortcodeMap;

  const entries: StandardEntry[] = [];
  const bySlug = new Map<string, string>();
  const slugByEmoji = new Map<string, string>();

  for (const item of compact) {
    if (!rgiEmoji.test(item.unicode)) continue;
    const raw = [
      ...(preferPrimary[item.hexcode] ?? []),
      ...toList(iamcal[item.hexcode]),
      ...toList(github[item.hexcode]),
      ...toList(cldr[item.hexcode]),
    ];
    const slugs: string[] = [];
    for (const candidate of raw) {
      const clean = candidate.toLowerCase();
      if (!slugChars.test(clean) || bySlug.has(clean)) continue;
      bySlug.set(clean, item.unicode);
      slugs.push(clean);
    }
    if (!slugs.length) continue;

    const slugWords = new Set(slugs.flatMap(s => s.split(/[_-]+/)));
    const tags: string[] = [];
    const seenTags = new Set<string>();
    const addTag = (rawTag: string) => {
      const tag = rawTag.toLowerCase().trim();
      if (!tag || slugWords.has(tag) || seenTags.has(tag)) return;
      seenTags.add(tag);
      tags.push(tag);
    };
    for (const tag of item.tags ?? []) addTag(tag);
    for (const word of item.label.split(/[^a-z0-9]+/i)) addTag(word);

    const normalized = item.unicode.replaceAll("\uFE0F", "");
    if (!slugByEmoji.has(normalized)) slugByEmoji.set(normalized, slugs[0]!);
    entries.push({
      emoji: item.unicode,
      slugs,
      tags,
      popular: popularRank.get(normalized) ?? 999,
      index: entries.length,
    });
  }

  catalogCache = { entries, bySlug, slugByEmoji };
  return catalogCache;
}

export function emojiBySlug(slug: string): string | undefined {
  return loadCatalog().bySlug.get(slug.toLowerCase());
}

export function slugForEmoji(emoji: string): string | undefined {
  return loadCatalog().slugByEmoji.get(emoji.replaceAll("\uFE0F", ""));
}

function findCustom(slug: string, custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>): Emoji | undefined {
  if (!custom) return undefined;
  if (custom instanceof Map) return custom.get(slug);
  return (custom as readonly Emoji[]).find(e => e.name === slug);
}

/** Workspace custom emoji always take precedence over built-in shortcodes of the same name. */
export function resolveEmoji(
  slug: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): ResolvedEmoji | undefined {
  const key = slug.toLowerCase();
  const own = findCustom(key, custom);
  if (own) return { kind: "custom", emoji: own };
  const standard = loadCatalog().bySlug.get(key);
  if (standard) return { kind: "standard", emoji: standard, slug: key };
  return undefined;
}

function hasUnescapedBacktick(text: string): boolean {
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (escaped) escaped = false;
    else if (ch === "\\") escaped = true;
    else if (ch === "`") return true;
  }
  return false;
}

function isWordBoundaryOk(before: string | undefined, after: string | undefined): boolean {
  return (!before || !wordChar.test(before)) && (!after || !wordChar.test(after));
}

function startsWithValidShortcode(
  segment: string,
  at: number,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): boolean {
  if (segment[at] !== ":") return false;
  const close = segment.indexOf(":", at + 1);
  if (close === -1 || close === at + 1 || close - at - 1 > 32) return false;
  const slug = segment.slice(at + 1, close);
  if (!slugChars.test(slug)) return false;
  const resolved = resolveEmoji(slug, custom);
  if (!resolved) return false;
  const after = segment[close + 1];
  if (after === ":" && !startsWithValidShortcode(segment, close + 1, custom)) return false;
  if (resolved.kind === "standard" && after && wordChar.test(after)) return false;
  return true;
}

/**
 * Scans a plain-text segment left-to-right for valid custom and standard `:slug:` shortcodes.
 * Blocks double-colon tokens like `std::thread::id`, preserves adjacent custom emoji like `yay:happy:`,
 * and allows chained `:happy::rocket:`.
 */
export function scanEmojiSegment(
  segment: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
  beforeSegment?: string,
  afterSegment?: string,
): EmojiRange[] {
  if (!segment.includes(":")) return [];
  const results: EmojiRange[] = [];
  let lastConsumedEnd = -1;
  let open = segment.indexOf(":");

  while (open !== -1) {
    const close = segment.indexOf(":", open + 1);
    if (close === -1) break;
    const slug = segment.slice(open + 1, close);
    const end = close + 1;

    if (!slug.length || slug.length > 32 || !slugChars.test(slug)) {
      open = close;
      continue;
    }

    const before = open > 0 ? segment[open - 1] : beforeSegment;
    const after = end < segment.length ? segment[end] : afterSegment;

    // Reject unconsumed double-colon tokens like `std::thread::id` while allowing chained `:a::b:`.
    const precedingDoubleColon = open > lastConsumedEnd && before === ":";
    const trailingDoubleColon = after === ":" && !startsWithValidShortcode(segment, end, custom);
    if (precedingDoubleColon || trailingDoubleColon) {
      open = close;
      continue;
    }

    const resolved = resolveEmoji(slug, custom);
    if (!resolved || (resolved.kind === "standard" && !isWordBoundaryOk(before, after))) {
      open = close;
      continue;
    }

    if (resolved.kind === "custom") {
      results.push({ kind: "custom", start: open, end, emoji: resolved.emoji });
    } else {
      results.push({ kind: "standard", start: open, end, emoji: resolved.emoji, slug: resolved.slug });
    }
    lastConsumedEnd = end;
    open = segment.indexOf(":", end);
  }

  return results;
}

/** Finds all valid custom and standard `:slug:` ranges in Markdown text, skipping code blocks, code spans, links and images. */
export function emojiRanges(
  text: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
  options?: { skipUnclosedBacktick?: boolean },
): EmojiRange[] {
  if (!text.includes(":")) return [];
  const colonOffsets = Array.from(text.matchAll(/:/g), m => m.index);
  if (colonOffsets.length < 2) return [];

  let next = 0;
  const ranges: EmojiRange[] = [];

  walkMarkdownTokens(markdownParser.lexer(text), {
    hasCandidate: raw => raw.includes(":"),
    count: raw => raw.match(/:/g)?.length ?? 0,
    position: () => next,
    seek: pos => {
      next = pos;
    },
    onLeaf(token: MarkedToken) {
      const localColons = Array.from(token.raw.matchAll(/:/g), m => m.index);
      const baseIndex = next;
      next += localColons.length;
      if (token.type !== "text" || localColons.length < 2) return;

      const colonIndexByPos = new Map<number, number>();
      for (let i = 0; i < localColons.length; i++) colonIndexByPos.set(localColons[i]!, i);

      const firstSrc = colonOffsets[baseIndex]!;
      const lastSrc = colonOffsets[baseIndex + localColons.length - 1]!;
      const tokenStartInText = firstSrc - localColons[0]!;
      const tokenEndInText = lastSrc + (token.raw.length - localColons.at(-1)!);
      const beforeToken = tokenStartInText > 0 ? text[tokenStartInText - 1] : undefined;
      const afterToken = tokenEndInText < text.length ? text[tokenEndInText] : undefined;

      for (const hit of scanEmojiSegment(token.raw, custom, beforeToken, afterToken)) {
        if (options?.skipUnclosedBacktick && hasUnescapedBacktick(token.raw.slice(0, hit.start))) continue;
        const openIdx = colonIndexByPos.get(hit.start);
        const closeIdx = colonIndexByPos.get(hit.end - 1);
        if (openIdx === undefined || closeIdx === undefined) continue;
        const start = colonOffsets[baseIndex + openIdx]!;
        const end = colonOffsets[baseIndex + closeIdx]! + 1;
        if (end - start !== hit.end - hit.start) continue;
        ranges.push(hit.kind === "custom" ? { ...hit, start, end } : { ...hit, start, end });
      }
    },
  });

  return ranges;
}

/** Whether `at` (and the trigger starting at `triggerStart`) sits in an eligible Markdown text leaf, not code/link/unclosed backtick. */
function isTriggerInTextLeaf(prefix: string, triggerStart: number): boolean {
  const colonOffsets = Array.from(prefix.matchAll(/:/g), m => m.index);
  let next = 0;
  let eligible = false;

  walkMarkdownTokens(markdownParser.lexer(prefix), {
    hasCandidate: raw => raw.includes(":"),
    count: raw => raw.match(/:/g)?.length ?? 0,
    position: () => next,
    seek: pos => {
      next = pos;
    },
    onLeaf(token: MarkedToken) {
      const localColons = Array.from(token.raw.matchAll(/:/g), m => m.index);
      const baseIndex = next;
      next += localColons.length;
      if (token.type !== "text" || !localColons.length) return;
      for (let i = 0; i < localColons.length; i++) {
        if (colonOffsets[baseIndex + i] === triggerStart) {
          if (!hasUnescapedBacktick(token.raw.slice(0, localColons[i]!))) eligible = true;
          return;
        }
      }
    },
  });

  return eligible;
}

/** Active `:query` autocomplete trigger at `cursor`, respecting code/links and chaining after valid `:emoji:`. */
export function emojiTrigger(
  text: string,
  cursor: number,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): EmojiTrigger | undefined {
  const at = Math.max(0, Math.min(cursor, text.length));
  if (at < 3) return undefined;
  const prefix = text.slice(0, at);
  const match = triggerPattern.exec(prefix);
  if (!match) return undefined;
  const start = at - match[0].length;
  const before = start > 0 ? prefix[start - 1] : undefined;
  if (before) {
    if (wordChar.test(before) || before === "/" || before === "\\") return undefined;
    if (before === ":") {
      const prior = emojiRanges(prefix.slice(0, start), custom, { skipUnclosedBacktick: true });
      if (prior.at(-1)?.end !== start) return undefined;
    }
  }
  if (!isTriggerInTextLeaf(prefix, start)) return undefined;
  return {
    query: match[1]!.toLowerCase(),
    start,
    end: at,
  };
}

/** Completed `:slug:` immediately before `cursor` that resolves to a standard Unicode emoji (never overrides custom emoji). */
export function completedEmojiAt(
  text: string,
  cursor: number,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): CompletedEmoji | undefined {
  const at = Math.max(0, Math.min(cursor, text.length));
  if (at < 3 || text[at - 1] !== ":") return undefined;
  const last = emojiRanges(text.slice(0, at), custom, { skipUnclosedBacktick: true }).at(-1);
  if (!last || last.end !== at || last.kind !== "standard") return undefined;
  return { start: last.start, end: last.end, emoji: last.emoji, slug: last.slug };
}

/** Finds valid custom workspace `:name:` ranges outside Markdown code and links for composer chips and highlighting. */
export function customEmojiRanges(
  text: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): Extract<EmojiRange, { kind: "custom" }>[] {
  if (!text.includes(":") || !custom) return [];
  const hasAny = custom instanceof Map ? custom.size > 0 : (custom as readonly Emoji[]).length > 0;
  if (!hasAny) return [];
  return emojiRanges(text, custom).filter((r): r is Extract<EmojiRange, { kind: "custom" }> => r.kind === "custom");
}

/** Replaces standard `:slug:` shortcodes with Unicode emoji outside Markdown code and links, keeping custom emoji intact. */
export function replaceStandardEmoji(
  text: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): string {
  if (!text.includes(":")) return text;
  let result = "";
  let from = 0;
  for (const hit of emojiRanges(text, custom)) {
    if (hit.kind !== "standard") continue;
    result += text.slice(from, hit.start) + hit.emoji;
    from = hit.end;
  }
  return from ? result + text.slice(from) : text;
}

function slugTier(slug: string, q: string): number {
  if (slug === q) return 0;
  if (slug.startsWith(q)) return 1;
  const parts = slug.split(/[_-]+/);
  if (parts.length > 1 && parts.some(part => part.startsWith(q))) return 2;
  if (slug.includes(q)) return 4;
  return 99;
}

type RankedSuggestion = {
  suggestion: EmojiSuggestion;
  tier: number;
  isCustom: number;
  popular: number;
  isAlias: number;
  length: number;
  index: number;
};

/** Searches workspace custom emoji and standard Slack-style emoji by slug or keyword. */
export function searchEmoji(query: string, custom: readonly Emoji[] = [], limit = 8): EmojiSuggestion[] {
  const q = query.trim().toLowerCase().replace(/^:+|:+$/g, "");
  if (!q || limit <= 0) return [];

  const { entries } = loadCatalog();
  const ranked: RankedSuggestion[] = [];
  const customNames = new Set<string>();

  for (let index = 0; index < custom.length; index++) {
    const item = custom[index]!;
    const name = item.name.toLowerCase();
    customNames.add(name);
    const tier = slugTier(name, q);
    if (tier < 99) {
      ranked.push({
        suggestion: { kind: "custom", slug: item.name, key: item.key },
        tier,
        isCustom: 0,
        popular: -1,
        isAlias: 0,
        length: name.length,
        index,
      });
    }
  }

  for (const entry of entries) {
    let bestTier = 99;
    let bestSlug = "";
    let bestAlias = 1;
    let visiblePrimary = "";

    for (let i = 0; i < entry.slugs.length; i++) {
      const slug = entry.slugs[i]!;
      if (customNames.has(slug)) continue;
      if (!visiblePrimary) visiblePrimary = slug;
      const tier = slugTier(slug, q);
      if (
        tier < bestTier ||
        (tier === bestTier && (i === 0 ? 0 : 1) < bestAlias) ||
        (tier === bestTier && (i === 0 ? 0 : 1) === bestAlias && slug.length < bestSlug.length)
      ) {
        bestTier = tier;
        bestSlug = slug;
        bestAlias = i === 0 ? 0 : 1;
      }
    }

    if (!visiblePrimary) continue;

    if (bestTier > 3 && entry.tags.length) {
      for (const tag of entry.tags) {
        if (tag === q || (tag.length >= 4 && q === tag + "s")) {
          bestTier = 3;
          bestSlug = visiblePrimary;
          bestAlias = 0;
          break;
        }
        if (bestTier === 99 && q.length >= 2 && tag.startsWith(q)) {
          bestTier = 5;
          bestSlug = visiblePrimary;
          bestAlias = 0;
        }
      }
    }

    if (bestTier < 99) {
      ranked.push({
        suggestion: { kind: "standard", slug: bestSlug, emoji: entry.emoji },
        tier: bestTier,
        isCustom: 1,
        popular: entry.popular,
        isAlias: bestAlias,
        length: bestSlug.length,
        index: entry.index,
      });
    }
  }

  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.isCustom - b.isCustom ||
      a.isAlias - b.isAlias ||
      a.popular - b.popular ||
      a.length - b.length ||
      a.index - b.index,
  );

  return ranked.slice(0, limit).map(r => r.suggestion);
}
