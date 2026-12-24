import { emojiCatalog } from "./emoji-data.ts";
import { pickerEmoji } from "./identity.ts";
import type { Emoji } from "./index.ts";

export type EmojiSuggestion =
  | { kind: "custom"; slug: string; key: string }
  | { kind: "standard"; slug: string; emoji: string };

export type ResolvedEmoji =
  | { kind: "custom"; emoji: Emoji }
  | { kind: "standard"; emoji: string; slug: string };

export type EmojiTrigger = { query: string; start: number; end: number };
export type CompletedEmoji = { start: number; end: number; emoji: string; slug: string };
export type CustomEmojiRange = { start: number; end: number; emoji: Emoji };

type StandardEntry = {
  emoji: string;
  slugs: string[];
  tags: string[];
  popular: number;
  index: number;
};

const popularRank = new Map<string, number>(
  pickerEmoji.map((emoji, index) => [emoji.replaceAll("\uFE0F", ""), index]),
);

const entries: StandardEntry[] = [];
const bySlug = new Map<string, string>();
const slugByEmoji = new Map<string, string>();

for (let index = 0; index < emojiCatalog.length; index++) {
  const row = emojiCatalog[index]!;
  const emoji = row[0];
  const slugs = row[1].split(",");
  const tags = row[2] ? row[2].split(",") : [];
  const normalized = emoji.replaceAll("\uFE0F", "");
  entries.push({
    emoji,
    slugs,
    tags,
    popular: popularRank.get(normalized) ?? 999,
    index,
  });
  if (!slugByEmoji.has(normalized)) slugByEmoji.set(normalized, slugs[0]!);
  for (const slug of slugs) {
    if (!bySlug.has(slug)) bySlug.set(slug, emoji);
  }
}

/** Matches a Slack-style `:emoji-slug:` bounded away from word characters, while allowing chained `:a::b:`. */
export const emojiShortcodePattern = /(?<![\p{L}\p{N}_]):([a-z0-9_+-]{1,32}):(?![\p{L}\p{N}_])/giu;

const triggerPattern = /(?<![\p{L}\p{N}_:/\\]):([a-z0-9_+-]{2,32})$/iu;
const completedPattern = /(?<![\p{L}\p{N}_/\\]):([a-z0-9_+-]{1,32}):$/iu;
const precedingShortcodePattern = /(?<![\p{L}\p{N}_/\\]):[a-z0-9_+-]{1,32}:$/iu;

export function emojiBySlug(slug: string): string | undefined {
  return bySlug.get(slug.toLowerCase());
}

export function slugForEmoji(emoji: string): string | undefined {
  return slugByEmoji.get(emoji.replaceAll("\uFE0F", ""));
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
  const standard = bySlug.get(key);
  if (standard) return { kind: "standard", emoji: standard, slug: key };
  return undefined;
}

/** Whether `cursor` lies inside a fenced code block or an unclosed inline backtick span. */
export function isInCodeContext(text: string, cursor: number): boolean {
  const prefix = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const lines = prefix.split("\n");
  let fenceChar = "";
  let fenceLength = 0;

  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i]!;
    if (!fenceChar) {
      const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (open && (open[1]![0] === "~" || !line.slice(open[0].length).includes("`"))) {
        fenceChar = open[1]![0]!;
        fenceLength = open[1]!.length;
      }
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === fenceChar && close[1]!.length >= fenceLength) {
        fenceChar = "";
        fenceLength = 0;
      }
    }
  }
  if (fenceChar) return true;

  const currentLine = lines.at(-1) ?? "";
  let openTicks = 0;
  let i = 0;
  while (i < currentLine.length) {
    if (currentLine[i] !== "`") {
      i++;
      continue;
    }
    let count = 0;
    while (i < currentLine.length && currentLine[i] === "`") {
      count++;
      i++;
    }
    if (openTicks === 0) openTicks = count;
    else if (count === openTicks) openTicks = 0;
  }
  return openTicks > 0;
}

/** Active `:query` autocomplete trigger at `cursor`, requiring 2+ chars so emoticons like `:D` and `:p` never hijack Enter. */
export function emojiTrigger(text: string, cursor: number): EmojiTrigger | undefined {
  const at = Math.max(0, Math.min(cursor, text.length));
  if (at < 3 || isInCodeContext(text, at)) return undefined;
  const prefix = text.slice(0, at);
  const match = triggerPattern.exec(prefix);
  if (!match) return undefined;
  return {
    query: match[1]!.toLowerCase(),
    start: at - match[0].length,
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
  if (at < 3 || text[at - 1] !== ":" || isInCodeContext(text, at)) return undefined;
  const prefix = text.slice(0, at);
  const match = completedPattern.exec(prefix);
  if (!match) return undefined;
  const start = at - match[0].length;
  // Allow chained `:a::b:` while blocking double-colon tokens like `std::x:`.
  if (start > 0 && prefix[start - 1] === ":" && !precedingShortcodePattern.test(prefix.slice(0, start))) {
    return undefined;
  }
  const slug = match[1]!.toLowerCase();
  const resolved = resolveEmoji(slug, custom);
  if (!resolved || resolved.kind !== "standard") return undefined;
  return { start, end: at, emoji: resolved.emoji, slug };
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

/** Finds valid custom workspace `:name:` ranges outside code spans/fences for composer chips and highlighting. */
export function customEmojiRanges(
  text: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): CustomEmojiRange[] {
  if (!text.includes(":") || !custom) return [];
  const hasAny = custom instanceof Map ? custom.size > 0 : (custom as readonly Emoji[]).length > 0;
  if (!hasAny) return [];
  const ranges: CustomEmojiRange[] = [];
  for (const match of text.matchAll(emojiShortcodePattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (isInCodeContext(text, start)) continue;
    const own = findCustom(match[1]!.toLowerCase(), custom);
    if (own) ranges.push({ start, end, emoji: own });
  }
  return ranges;
}

/** Replaces standard `:slug:` shortcodes with Unicode emoji outside code spans/fences, keeping custom workspace emoji intact. */
export function replaceStandardEmoji(
  text: string,
  custom?: readonly Emoji[] | ReadonlyMap<string, Emoji>,
): string {
  if (!text.includes(":")) return text;
  let result = "";
  let from = 0;
  for (const match of text.matchAll(emojiShortcodePattern)) {
    const start = match.index;
    if (isInCodeContext(text, start)) continue;
    const resolved = resolveEmoji(match[1]!, custom);
    if (!resolved || resolved.kind !== "standard") continue;
    result += text.slice(from, start) + resolved.emoji;
    from = start + match[0].length;
  }
  return from ? result + text.slice(from) : text;
}
