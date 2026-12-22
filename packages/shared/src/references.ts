import { marked, type MarkedToken, type Token } from "marked";
import type { Channel, Member, Message } from "./index.ts";

export type MessageLink = {
  seq: number;
  thread?: number;
  channelPath: string;
  path: string;
};

export type MessageLinkRange = {
  start: number;
  end: number;
  href: string;
  link: MessageLink;
};

const positiveInt = /^[1-9]\d*$/;
const bareUrl = /https?:\/\/[^\s<>]+/gi;

function parsePositiveInt(value: string | null): number | undefined {
  if (!value || !positiveInt.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : undefined;
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function messagePath(
  spaceSlug: string,
  channel: Channel,
  members: Member[],
  seq: number,
  thread?: number,
): string {
  const segments = channel.dm
    ? ["dm", ...channel.dm.map(id => members.find(m => m.id === id)?.handle ?? id).sort()]
    : [channel.name];
  const base = "/" + [spaceSlug, ...segments].map(encodeURIComponent).join("/");
  const params = new URLSearchParams();
  if (thread) params.set("thread", String(thread));
  params.set("m", String(seq));
  return `${base}?${params}`;
}

export function parseMessageLink(href: string, origin: string, spaceSlug: string): MessageLink | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== origin) return null;
  const seq = parsePositiveInt(url.searchParams.get("m"));
  if (!seq) return null;
  const rawThread = url.searchParams.get("thread");
  const thread = rawThread === null ? undefined : parsePositiveInt(rawThread);
  if (rawThread !== null && !thread) return null;

  const segments = url.pathname.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (segments.length < 2) return null;
  const slug = decodeSegment(segments[0]);
  if (!slug || slug.normalize("NFKC").toLowerCase() !== spaceSlug.normalize("NFKC").toLowerCase()) return null;

  const channelParts: string[] = [];
  for (const part of segments.slice(1)) {
    const decoded = decodeSegment(part);
    if (!decoded) return null;
    channelParts.push(decoded);
  }
  const channelPath = channelParts.join("/");
  if (channelPath.startsWith("-/") || channelPath === "-") return null;

  return {
    seq,
    ...(thread ? { thread } : {}),
    channelPath,
    path: url.pathname + url.search,
  };
}

function trimUrlEnd(raw: string): string {
  let value = raw;
  while (value.length) {
    const last = value.at(-1)!;
    if (/[.,;:!?'"`]/.test(last)) {
      value = value.slice(0, -1);
      continue;
    }
    if (last === ")" && (value.match(/\)/g)?.length ?? 0) > (value.match(/\(/g)?.length ?? 0)) {
      value = value.slice(0, -1);
      continue;
    }
    if (last === "]" && (value.match(/\]/g)?.length ?? 0) > (value.match(/\[/g)?.length ?? 0)) {
      value = value.slice(0, -1);
      continue;
    }
    if (last === "}" && (value.match(/\}/g)?.length ?? 0) > (value.match(/\{/g)?.length ?? 0)) {
      value = value.slice(0, -1);
      continue;
    }
    break;
  }
  return value;
}

export function messageLinkRanges(text: string, origin: string, spaceSlug: string): MessageLinkRange[] {
  if (!text.includes("?m=") && !text.includes("&m=")) return [];
  const offsets = Array.from(text.matchAll(bareUrl), m => ({ start: m.index, raw: m[0] }));
  if (!offsets.length) return [];

  let next = 0;
  const ranges: MessageLinkRange[] = [];

  function consume(raw: string) {
    for (const _ of raw.matchAll(bareUrl)) next++;
  }

  function visit(raw: Token): void {
    const token = raw as MarkedToken;
    if (!/https?:/i.test(token.raw)) return;
    if (token.type === "list") return token.items.forEach(visit);
    if (token.type === "table") {
      const lines = token.raw.split("\n");
      lines.splice(1, 1);
      [token.header, ...token.rows].forEach((row, i) => {
        const end = next + (lines[i].match(bareUrl)?.length ?? 0);
        for (const cell of row) cell.tokens.forEach(visit);
        next = end;
      });
      return;
    }
    if (token.type === "link") {
      const count = token.raw.match(bareUrl)?.length ?? 0;
      const startEntry = offsets[next];
      next += count;
      if (count === 1 && startEntry && token.raw === token.href) {
        const href = trimUrlEnd(token.href);
        if (text.startsWith(href, startEntry.start)) {
          const link = parseMessageLink(href, origin, spaceSlug);
          if (link) ranges.push({ start: startEntry.start, end: startEntry.start + href.length, href, link });
        }
      }
      return;
    }
    if (token.type !== "image" && "tokens" in token && token.tokens) {
      return token.tokens.forEach(visit);
    }
    consume(token.raw);
  }

  marked.lexer(text).forEach(visit);
  return ranges;
}

export function plainTextSummary(text: string, maxLength = 160, multiline = false): string {
  let clean = text
    .replace(/\r\n?/g, "\n")
    // Unwrap fenced code blocks while keeping their contents readable.
    .replace(/```[^\n]*\n([\s\S]*?)```/g, "$1")
    // Inline images -> alt text.
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, (_, alt: string) => alt.trim() || "Image")
    // Markdown links -> label.
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // Inline code -> inner text.
    .replace(/`([^`]+)`/g, "$1")
    // Strip heading, blockquote, and list prefixes per line.
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d+\.[ \t]+)/gm, "")
    // Strip bold/italic/strikethrough delimiters without touching underscores inside identifiers.
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
    .replace(/(?<![\p{L}\p{N}_])__([^_]+)__(?![\p{L}\p{N}_])/gu, "$1")
    .replace(/(?<![\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, "$1");

  if (multiline) {
    clean = clean
      .split("\n")
      .map(line => line.replace(/[ \t]+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  } else {
    clean = clean.replace(/\s+/g, " ").trim();
  }

  if (clean.length <= maxLength) return clean;
  return clean.slice(0, Math.max(1, maxLength - 1)).trimEnd() + "…";
}

export function messageSnippet(
  message: Pick<Message, "text" | "deleted" | "card" | "files">,
  maxLength = 140,
  multiline = false,
): string {
  if (message.deleted) return "";
  if (message.text) return plainTextSummary(message.text, maxLength, multiline);
  if (message.card?.title) return message.card.title.slice(0, maxLength);
  if (message.files[0]?.name) return message.files[0].name.slice(0, maxLength);
  return "";
}
