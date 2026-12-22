import { marked, type MarkedToken, type Token, type Tokens } from "marked";

const handle = /(?<![\p{L}\p{N}_@])@([a-z0-9-]+)(?![\p{L}\p{N}_@-])/iuy;
const channelRef = /(?<![\p{L}\p{N}\p{M}_&#])#([\p{L}\p{N}][\p{L}\p{N}\p{M}_-]{0,47})(?![\p{L}\p{N}\p{M}_#-])/iuy;

type Mention = { start: number; end: number; handle: string };
export type ChannelMention = { start: number; end: number; channel: string };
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

export function mentionRanges(text: string, markdown?: Markdown) {
  const ranges: Mention[] = [];
  if (!text.includes("@")) return ranges;

  // Marked normalizes newlines and strips indentation. Literal @s still occur in
  // source order in the leaf tokens, including the ones we must skip.
  const offsets = Array.from(text.matchAll(/@/g), m => m.index);
  let next = 0;
  function visit(raw: Token): void {
    const token = raw as MarkedToken;
    if (!token.raw.includes("@")) return;
    if (token.type === "list") return token.items.forEach(visit);
    if (token.type === "table") {
      // GFM discards overflow cells. Advance past the entire source row.
      const lines = token.raw.split("\n");
      lines.splice(1, 1); // Skip the header delimiter.
      [token.header, ...token.rows].forEach((row, i) => {
        const end = next + (lines[i].match(/@/g)?.length ?? 0);
        for (const cell of row) cell.tokens.forEach(visit);
        next = end;
      });
      return;
    }
    if (token.type !== "link" && token.type !== "image" && "tokens" in token && token.tokens) {
      return token.tokens.forEach(visit);
    }

    const local: Mention[] = [];
    for (const { index } of token.raw.matchAll(/@/g)) {
      const start = offsets[next++];
      if (token.type !== "text") continue;
      handle.lastIndex = start;
      const match = handle.exec(text);
      if (!match || !token.raw.startsWith(match[0], index)) continue;
      const name = match[1].toLowerCase();
      ranges.push({ start, end: start + match[0].length, handle: name });
      if (markdown) local.push({ start: index, end: index + match[0].length, handle: name });
    }
    if (token.type === "text" && local.length) markdown?.onText(token, local);
  }
  (markdown?.tokens ?? marked.lexer(text)).forEach(visit);
  return ranges;
}

export function inlineRanges(text: string, markdown?: InlineMarkdown): InlineRef[] {
  const ranges: InlineRef[] = [];
  if (!text.includes("@") && !text.includes("#")) return ranges;

  const offsets = Array.from(text.matchAll(/[@#]/g), m => m.index);
  let next = 0;
  function visit(raw: Token): void {
    const token = raw as MarkedToken;
    if (!token.raw.includes("@") && !token.raw.includes("#")) return;
    if (token.type === "list") return token.items.forEach(visit);
    if (token.type === "table") {
      const lines = token.raw.split("\n");
      lines.splice(1, 1);
      [token.header, ...token.rows].forEach((row, i) => {
        const end = next + (lines[i].match(/[@#]/g)?.length ?? 0);
        for (const cell of row) cell.tokens.forEach(visit);
        next = end;
      });
      return;
    }
    if (token.type === "heading") {
      // ATX headings carry leading (and optional closing) # delimiters outside token.tokens.
      const total = token.raw.match(/[@#]/g)?.length ?? 0;
      const end = next + total;
      const leading = /^ {0,3}(#+)/.exec(token.raw)?.[1].length ?? 0;
      next += leading;
      token.tokens?.forEach(visit);
      next = end;
      return;
    }
    if (token.type !== "link" && token.type !== "image" && "tokens" in token && token.tokens) {
      return token.tokens.forEach(visit);
    }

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
  }
  (markdown?.tokens ?? marked.lexer(text)).forEach(visit);
  return ranges;
}

export function channelRanges(text: string): ChannelMention[] {
  if (!text.includes("#")) return [];
  return inlineRanges(text).flatMap(ref =>
    ref.kind === "channel" ? [{ start: ref.start, end: ref.end, channel: ref.channel }] : [],
  );
}
