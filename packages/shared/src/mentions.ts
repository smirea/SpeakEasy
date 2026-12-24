import { marked, type MarkedToken, type Token, type Tokens } from "marked";

const handle = /(?<![\p{L}\p{N}_@])@([a-z0-9-]+)(?![\p{L}\p{N}_@-])/iuy;
const channelRef = /(?<![\p{L}\p{N}\p{M}_&#])#([\p{L}\p{N}][\p{L}\p{N}\p{M}_-]{0,47})(?![\p{L}\p{N}\p{M}_#-])/iuy;

type Mention = { start: number; end: number; handle: string };
export type InlineRef =
  | { kind: "mention"; start: number; end: number; handle: string }
  | { kind: "channel"; start: number; end: number; channel: string };

type Markdown = {
  tokens: Token[];
  // The renderer needs offsets within token.raw, before entity decoding.
  onText: (token: Tokens.Text, mentions: Mention[]) => void;
};

type InlineMarkdown = {
  tokens: Token[];
  onText: (token: Tokens.Text, refs: InlineRef[]) => void;
};

export function walkMarkdownTokens(
  tokens: Token[],
  options: {
    hasCandidate: (raw: string) => boolean;
    count: (raw: string) => number;
    position: () => number;
    seek: (pos: number) => void;
    onBlock?: () => void;
    onHeading?: (token: Tokens.Heading, visitChildren: () => void) => void;
    onLink?: (token: Tokens.Link) => void;
    onLeaf: (token: MarkedToken) => void;
  },
) {
  function visit(raw: Token): void {
    const token = raw as MarkedToken;
    if (!options.hasCandidate(token.raw)) return;
    if (token.type === "list") return token.items.forEach(visit);
    if (token.type === "table") {
      // GFM discards overflow cells, and the alignment row (`:---:`) carries colons outside any cell token.
      const lines = token.raw.split("\n");
      const [delimiter] = lines.splice(1, 1);
      [token.header, ...token.rows].forEach((row, i) => {
        const end = options.position() + options.count(lines[i]);
        for (const cell of row) {
          options.onBlock?.();
          cell.tokens.forEach(visit);
        }
        options.seek(end);
        if (i === 0 && delimiter) options.seek(options.position() + options.count(delimiter));
      });
      return;
    }
    if (token.type === "heading") {
      options.onBlock?.();
      if (options.onHeading) return options.onHeading(token, () => token.tokens?.forEach(visit));
      return token.tokens?.forEach(visit);
    }
    if (token.type === "paragraph" || token.type === "list_item") {
      options.onBlock?.();
    }
    if (token.type === "link") {
      if (options.onLink) return options.onLink(token);
      return options.onLeaf(token);
    }
    if (token.type !== "image" && "tokens" in token && token.tokens) {
      return token.tokens.forEach(visit);
    }
    options.onLeaf(token);
  }
  tokens.forEach(visit);
}

export function inlineRanges(text: string, markdown?: InlineMarkdown): InlineRef[] {
  const ranges: InlineRef[] = [];
  if (!text.includes("@") && !text.includes("#")) return ranges;

  // Marked normalizes newlines and strips indentation. Literal @/# still occur in
  // source order in the leaf tokens, including the ones we must skip.
  const offsets = Array.from(text.matchAll(/[@#]/g), m => m.index);
  let next = 0;

  walkMarkdownTokens(markdown?.tokens ?? marked.lexer(text), {
    hasCandidate: raw => raw.includes("@") || raw.includes("#"),
    count: raw => raw.match(/[@#]/g)?.length ?? 0,
    position: () => next,
    seek: pos => {
      next = pos;
    },
    onHeading(token, visitChildren) {
      // ATX headings carry leading (and optional closing) # delimiters outside token.tokens.
      const end = next + (token.raw.match(/[@#]/g)?.length ?? 0);
      next += /^ {0,3}(#+)/.exec(token.raw)?.[1].length ?? 0;
      visitChildren();
      next = end;
    },
    onLeaf(token) {
      const local: InlineRef[] = [];
      for (const { 0: sigil, index } of token.raw.matchAll(/[@#]/g)) {
        const start = offsets[next++];
        if (token.type !== "text") continue;
        if (sigil === "@") {
          handle.lastIndex = start;
          const match = handle.exec(text);
          if (!match || !token.raw.startsWith(match[0], index)) continue;
          const name = match[1].toLowerCase();
          ranges.push({ kind: "mention", start, end: start + match[0].length, handle: name });
          if (markdown) local.push({ kind: "mention", start: index, end: index + match[0].length, handle: name });
        } else {
          channelRef.lastIndex = start;
          const match = channelRef.exec(text);
          if (!match || !token.raw.startsWith(match[0], index)) continue;
          const name = match[1].normalize("NFC").toLowerCase();
          ranges.push({ kind: "channel", start, end: start + match[0].length, channel: name });
          if (markdown) local.push({ kind: "channel", start: index, end: index + match[0].length, channel: name });
        }
      }
      if (token.type === "text" && local.length) markdown?.onText(token, local);
    },
  });
  return ranges;
}

export function mentionRanges(text: string, markdown?: Markdown): Mention[] {
  if (!text.includes("@")) return [];
  return inlineRanges(
    text,
    markdown && {
      tokens: markdown.tokens,
      onText(token, refs) {
        const mentions = refs.flatMap(ref =>
          ref.kind === "mention" ? [{ start: ref.start, end: ref.end, handle: ref.handle }] : [],
        );
        if (mentions.length) markdown.onText(token, mentions);
      },
    },
  ).flatMap(ref => (ref.kind === "mention" ? [{ start: ref.start, end: ref.end, handle: ref.handle }] : []));
}
