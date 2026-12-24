import { marked } from "marked";
import { docText } from "./blocks.ts";
import type { Message } from "./index.ts";
import { walkMarkdownTokens } from "./mentions.ts";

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

function matchesSpaceSlug(slug: string, allowed: string | readonly string[]) {
  const target = slug.normalize("NFKC").toLowerCase();
  if (typeof allowed === "string") return target === allowed.normalize("NFKC").toLowerCase();
  return allowed.some(candidate => target === candidate.normalize("NFKC").toLowerCase());
}

export function parseMessageLink(href: string, origin: string, spaceSlug: string | readonly string[]): MessageLink | null {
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
  if (!slug || !matchesSpaceSlug(slug, spaceSlug)) return null;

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

export function messageLinkRanges(text: string, origin: string, spaceSlug: string | readonly string[]): MessageLinkRange[] {
  if (!text.includes("?m=") && !text.includes("&m=")) return [];
  const offsets = Array.from(text.matchAll(bareUrl), m => ({ start: m.index, raw: m[0] }));
  if (!offsets.length) return [];

  let next = 0;
  const ranges: MessageLinkRange[] = [];

  walkMarkdownTokens(marked.lexer(text), {
    hasCandidate: raw => /https?:/i.test(raw),
    count: raw => raw.match(bareUrl)?.length ?? 0,
    position: () => next,
    seek: pos => {
      next = pos;
    },
    onLink(token) {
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
    },
    onLeaf(token) {
      next += token.raw.match(bareUrl)?.length ?? 0;
    },
  });
  return ranges;
}

export function plainTextSummary(
  text: string,
  maxLength = 160,
  multiline = false,
  formatEmoji?: (text: string) => string,
): string {
  const normalized = text.replace(/\r\n?/g, "\n");
  let clean = (formatEmoji ? formatEmoji(normalized) : normalized)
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
  message: Pick<Message, "text" | "deleted" | "files">,
  maxLength = 140,
  multiline = false,
  formatEmoji?: (text: string) => string,
): string {
  if (message.deleted) return "";
  const text = message.text && docText(message.text);
  if (text) return plainTextSummary(text, maxLength, multiline, formatEmoji);
  if (message.files[0]?.name) return message.files[0].name.slice(0, maxLength);
  return "";
}
