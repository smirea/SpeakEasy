import {
  findUnits,
  followedByMeridiem,
  hasHandle,
  inlineRanges,
  isSameUrlText,
  markdownLink,
  markdownParser,
  matchLeadingUnitEquivalent,
  messageLinkRanges,
  parseMessageLink,
  spaceSlugs,
  type Channel,
  type Emoji,
  type Member,
  type MessageLink,
  type Space,
  type UnitMatch,
} from "@repo/shared";
import { emojiRanges, scanEmojiSegment } from "@repo/shared/emoji";
import { dressCallouts, dressLists, dressTables } from "./dress.ts";
import { followingInlineText } from "./inlineText.ts";
import type { Room } from "./room.svelte.ts";
import DOMPurify from "dompurify";
import { Renderer, type Token, type Tokens } from "marked";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function toPreviewSpan(link: HTMLAnchorElement) {
  const span = document.createElement("span");
  span.className = "preview-link";
  span.append(...link.childNodes);
  link.replaceWith(span);
}

const parser = markdownParser;
parser.use({ renderer: { html: ({ text }) => `<span>${escape(text)}</span>` } });

const renderer = new Renderer();
const sanitizedCache = new Map<string, HTMLTemplateElement>();
const sanitizedLimit = 500;

function sanitizedFragment(text: string, article: boolean): DocumentFragment | Text {
  const key = (article ? "a:" : "m:") + text;
  const cached = sanitizedCache.get(key);
  if (cached) {
    sanitizedCache.delete(key);
    sanitizedCache.set(key, cached);
    return cached.content.cloneNode(true) as DocumentFragment;
  }

  const tokens = parser.lexer(text, { ...parser.defaults, breaks: !article });
  inlineRanges(text, {
    tokens,
    onText(token, refs) {
      // Mark only literal source mentions and channel refs, before the browser decodes entities.
      const render = (part: string) => renderer.text({ type: "text", raw: part, text: part });
      let html = "";
      let from = 0;
      for (const ref of refs) {
        html += render(token.raw.slice(from, ref.start));
        const attr = ref.kind === "mention" ? "data-mention" : "data-channel";
        html += `<span ${attr}>${escape(token.raw.slice(ref.start, ref.end))}</span>`;
        from = ref.end;
      }
      token.text = html + render(token.raw.slice(from));
      token.escaped = true;
    },
  });
  // Keep backslash-escaped colons (`\:fire:`) in their own `<span>` so DOM emoji scanning skips them, matching iOS.
  if (text.includes("\\:")) {
    const markEscapedColons = (list: Token[] | undefined) => {
      for (const token of list ?? []) {
        if (token.type === "escape" && token.text === ":") {
          const textToken = token as unknown as Tokens.Text;
          textToken.type = "text";
          textToken.escaped = true;
          textToken.text = "<span>:</span>";
        }
        if ("tokens" in token && token.tokens) markEscapedColons(token.tokens);
        if (token.type === "list") markEscapedColons(token.items);
        if (token.type === "table") {
          for (const cell of token.header) markEscapedColons(cell.tokens);
          for (const row of token.rows) for (const cell of row) markEscapedColons(cell.tokens);
        }
      }
    };
    markEscapedColons(tokens);
  }
  const fragment = DOMPurify.sanitize(parser.parser(tokens), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "p",
      "span",
      "br",
      "hr",
      "blockquote",
      "ul",
      "ol",
      "li",
      "input",
      "pre",
      "code",
      "strong",
      "em",
      "del",
      "a",
      "img",
      "table",
      "thead",
      "tbody",
      "th",
      "tr",
      "td",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
    ],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "align", "start", "disabled", "type", "checked"],
  });
  if (!fragment) return document.createTextNode(text);

  // Store the sanitized DOM tree so repeat renders skip marked + DOMPurify via native cloneNode.
  const template = document.createElement("template");
  template.content.append(fragment);
  sanitizedCache.set(key, template);
  while (sanitizedCache.size > sanitizedLimit) {
    const oldest = sanitizedCache.keys().next().value;
    if (oldest === undefined) break;
    sanitizedCache.delete(oldest);
  }
  return template.content.cloneNode(true) as DocumentFragment;
}

type MarkdownRoom = Pick<Room, "members" | "channels" | "emoji" | "fileUrl"> & {
  space?: Pick<Space, "slug" | "aliases">;
  memberByHandle?: Map<string, Member>;
  channelByName?: Map<string, Channel>;
  emojiMap?: Map<string, Emoji>;
};

export type MarkdownMode = "full" | "article" | "inline" | "preview";

export type MarkdownRenderers = {
  mention: (member: Member) => HTMLElement;
  channel?: (channel: Channel, interactive: boolean) => HTMLElement;
  message?: (link: MessageLink, interactive: boolean) => HTMLElement;
  unit?: (match: UnitMatch, insideLink: boolean) => HTMLElement;
  /** Remembers whether a foldable note is open. */
  fold?: (title: string, details: HTMLDetailsElement, open: boolean) => void;
};

export function markdown(
  text: string,
  { members, channels, emoji, fileUrl, space, memberByHandle, channelByName, emojiMap }: MarkdownRoom,
  renderers: MarkdownRenderers,
  mode: MarkdownMode = "full",
) {
  const findMember = (handle: string) =>
    memberByHandle ? memberByHandle.get(handle) : members.find(m => hasHandle(m, handle));
  const findChannel = (name: string) =>
    channelByName ? channelByName.get(name) : channels.find(c => !c.dm && c.name === name);
  const slugs = space ? spaceSlugs(space) : [];
  const origin = typeof location !== "undefined" ? location.origin : "";

  const customEmoji = emojiMap ?? emoji;
  const customEmojiNode = (name: string, key: string) => {
    const img = document.createElement("img");
    img.className = "emoji";
    img.alt = img.title = `:${name}:`;
    img.src = fileUrl(key);
    return img;
  };

  if (mode === "inline") {
    const tokens: Array<{ start: number; end: number; node: Node | string }> = [];
    for (const ref of inlineRanges(text)) {
      if (ref.kind === "mention") {
        const member = findMember(ref.handle);
        if (member) tokens.push({ start: ref.start, end: ref.end, node: renderers.mention(member) });
      } else if (renderers.channel) {
        const ch = findChannel(ref.channel);
        if (ch) tokens.push({ start: ref.start, end: ref.end, node: renderers.channel(ch, false) });
      }
    }
    if (renderers.message && slugs.length && origin) {
      for (const item of messageLinkRanges(text, origin, slugs)) {
        tokens.push({ start: item.start, end: item.end, node: renderers.message(item.link, false) });
      }
    }
    if (text.includes(":")) {
      for (const hit of emojiRanges(text, customEmoji)) {
        tokens.push({
          start: hit.start,
          end: hit.end,
          node: hit.kind === "custom" ? customEmojiNode(hit.emoji.name, hit.emoji.key) : hit.emoji,
        });
      }
    }
    tokens.sort((a, b) => a.start - b.start);
    const preview = document.createDocumentFragment();
    let from = 0;
    for (const token of tokens) {
      if (token.start < from) continue;
      if (token.start > from) preview.append(text.slice(from, token.start));
      preview.append(token.node);
      from = token.end;
    }
    if (from < text.length) preview.append(text.slice(from));
    return preview;
  }

  const interactive = mode !== "preview";
  const fragment = sanitizedFragment(text, mode === "article");
  if (!(fragment instanceof DocumentFragment)) return fragment;

  for (const label of fragment.querySelectorAll("span[data-mention]")) {
    const handle = label.textContent.slice(1).toLowerCase();
    const member = findMember(handle);
    if (member) {
      const el = renderers.mention(member);
      el.dataset.mention = "";
      label.replaceWith(el);
    } else {
      label.replaceWith(label.textContent);
    }
  }

  for (const label of fragment.querySelectorAll("span[data-channel]")) {
    const name = label.textContent.slice(1).normalize("NFC").toLowerCase();
    const ch = findChannel(name);
    if (ch && renderers.channel) {
      const el = renderers.channel(ch, interactive);
      el.dataset.channel = "";
      label.replaceWith(el);
    } else {
      label.replaceWith(label.textContent);
    }
  }

  // Match emoji before unwrapping relative and mail links so their labels stay intact.
  if (text.includes(":")) {
    const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.data.includes(":") && !node.parentElement?.closest("code, pre, a, span")) nodes.push(node);
    }
    for (const node of nodes) {
      const hits = scanEmojiSegment(node.data, customEmoji);
      if (!hits.length) continue;
      let start = 0;
      const parts: (string | HTMLElement)[] = [];
      for (const hit of hits) {
        if (hit.start > start) parts.push(node.data.slice(start, hit.start));
        parts.push(hit.kind === "custom" ? customEmojiNode(hit.emoji.name, hit.emoji.key) : hit.emoji);
        start = hit.end;
      }
      if (start < node.data.length) parts.push(node.data.slice(start));
      node.replaceWith(...parts);
    }
  }

  for (const link of fragment.querySelectorAll("a")) {
    if (link.closest("[data-channel], [data-message-ref]")) continue;
    const href = link.getAttribute("href") ?? "";
    const messageLink = slugs.length && origin ? parseMessageLink(href, origin, slugs) : null;
    if (messageLink) {
      if (renderers.message && !link.childElementCount && isSameUrlText(link.textContent, href)) {
        const el = renderers.message(messageLink, interactive);
        el.dataset.messageRef = "";
        link.replaceWith(el);
      } else if (!interactive) {
        toPreviewSpan(link);
      } else {
        link.setAttribute("href", messageLink.path);
      }
      continue;
    }
    const kind = markdownLink(href);
    if (!kind) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    if (kind !== "web") {
      if (!interactive) toPreviewSpan(link);
      else if (kind === "detail") {
        link.dataset.sveltekitReplacestate = "";
        link.dataset.sveltekitReset = "false";
      }
      continue;
    }
    if (!interactive) {
      toPreviewSpan(link);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  // Before units turn into the reader's own, so a table takes the same shape for everyone.
  if (mode === "article" || mode === "full") {
    dressTables(fragment);
    dressLists(fragment);
    dressCallouts(fragment, renderers.fold);
  }

  if (renderers.unit && /\d/.test(text)) {
    const unitWalker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    const unitNodes: Text[] = [];
    while (unitWalker.nextNode()) {
      const node = unitWalker.currentNode as Text;
      if (!/\d/.test(node.data)) continue;
      if (node.parentElement?.closest("code, pre, [data-mention], [data-channel], [data-message-ref], [data-unit]")) continue;
      const anchor = node.parentElement?.closest("a");
      if (anchor && /^https?:\/\//i.test(anchor.textContent.trim())) continue;
      unitNodes.push(node);
    }
    for (const node of unitNodes) {
      if (!node.isConnected && !node.parentNode) continue;
      const matches = findUnits(node.data);
      if (!matches.length) continue;
      // Leave `**10:30** PM` untouched when the meridiem sits outside the formatted run.
      if (followedByMeridiem(followingInlineText(node), matches.at(-1)!, node.data.length)) {
        matches.pop();
        if (!matches.length) continue;
      }
      // Handle bold/italic primary value followed immediately by a sibling bracketed equivalent,
      // e.g. `**MXN 10,650** (~$533)`, `**12 km** (7.5 mi)`, or `**22°C** (72°F)`.
      const last = matches.at(-1)!;
      const parent = node.parentElement;
      if (
        last.end === node.data.length &&
        !last.collapsed &&
        parent &&
        parent.matches("strong, b, em, i") &&
        parent.lastChild === node &&
        parent.nextSibling?.nodeType === Node.TEXT_NODE
      ) {
        const sibling = parent.nextSibling as Text;
        const consumed = matchLeadingUnitEquivalent(sibling.data, last);
        if (consumed > 0) {
          last.raw += sibling.data.slice(0, consumed);
          last.collapsed = true;
          sibling.data = sibling.data.slice(consumed);
        }
      }
      const insideLink = !interactive || !!parent?.closest("a");
      let start = 0;
      const parts: (string | HTMLElement)[] = [];
      for (const match of matches) {
        if (match.start > start) parts.push(node.data.slice(start, match.start));
        const el = renderers.unit(match, insideLink);
        el.dataset.unit = "";
        parts.push(el);
        start = match.end;
      }
      if (start < node.data.length) parts.push(node.data.slice(start));
      node.replaceWith(...parts);
    }
  }

  if (interactive) {
    for (const pre of fragment.querySelectorAll("pre")) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Copy";
      let timer: ReturnType<typeof setTimeout> | undefined;
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(pre.textContent.replace(/\n$/, ""));
          button.textContent = "Copied";
        } catch {
          button.textContent = "Copy failed";
        }
        clearTimeout(timer);
        timer = setTimeout(() => (button.textContent = "Copy"), 1800);
      };
      const block = document.createElement("div");
      block.className = "code-block";
      pre.replaceWith(block);
      block.append(button, pre);
    }
  }
  return fragment;
}
