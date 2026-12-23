import {
  findUnits,
  hasHandle,
  inlineRanges,
  isSameUrlText,
  markdownParser,
  matchLeadingUnitEquivalent,
  messageLinkRanges,
  parseMessageLink,
  type Channel,
  type Emoji,
  type Member,
  type MessageLink,
  type UnitMatch,
} from "@repo/shared";
import type { Room } from "./room.svelte.ts";
import DOMPurify from "dompurify";
import { Renderer } from "marked";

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
  space?: { slug: string };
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

/** One row of facts under their names reads better as large numbers with labels than as a grid. */
function dressTables(fragment: DocumentFragment) {
  for (const table of fragment.querySelectorAll("table")) {
    const heads = [...table.querySelectorAll("thead th")], cells = [...table.querySelectorAll("tbody td")];
    if (table.querySelectorAll("tbody tr").length !== 1 || heads.length < 2 || heads.length > 6 || cells.length !== heads.length) continue;
    if (heads.some(head => !head.textContent.trim()) || cells.some(cell => cell.textContent.length > 24)) continue;
    const numbers = document.createElement("div");
    numbers.className = "numbers";
    for (const [i, cell] of cells.entries()) {
      const one = document.createElement("div"), value = document.createElement("b"), label = document.createElement("span");
      value.append(...cell.childNodes);
      label.append(...heads[i].childNodes);
      one.append(value, label);
      numbers.append(one);
    }
    table.replaceWith(numbers);
  }
}

const callout = /^\s*\[!(IMPORTANT|WARNING|CAUTION|TIP|NOTE)\]([-+])?[ \t]*/i;
/** `> [!NOTE]- Title` as something that stands out, and folds when it says so. */
function dressCallouts(fragment: DocumentFragment, fold: MarkdownRenderers["fold"]) {
  for (const quote of fragment.querySelectorAll("blockquote")) {
    const first = quote.firstElementChild, words = first?.firstChild;
    const match = words?.nodeType === Node.TEXT_NODE ? callout.exec((words as Text).data) : null;
    if (!match || !first) continue;
    (words as Text).data = (words as Text).data.slice(match[0].length);
    // The rest of the first line is its title. A page keeps the line break as text, a message as an element.
    const title: Node[] = [];
    for (let node = first.firstChild; node; node = first.firstChild) {
      if (node.nodeName === "BR") {
        node.remove();
        break;
      }
      const at = node.nodeType === Node.TEXT_NODE ? (node as Text).data.indexOf("\n") : -1;
      if (at < 0) {
        title.push(node);
        node.remove();
        continue;
      }
      title.push(document.createTextNode((node as Text).data.slice(0, at)));
      (node as Text).data = (node as Text).data.slice(at + 1);
      break;
    }
    if (!first.childNodes.length) first.remove();
    const heading = title.map(node => node.textContent).join("").trim();
    const box = document.createElement(match[2] ? "details" : "aside");
    box.className = `callout ${match[1].toLowerCase()}`;
    if (heading || match[2]) {
      const top = document.createElement(match[2] ? "summary" : "strong");
      if (heading) top.append(...title);
      else top.append("More");
      box.append(top);
    }
    const inside = document.createElement("div");
    inside.append(...quote.childNodes);
    box.append(inside);
    if (box instanceof HTMLDetailsElement) {
      box.open = match[2] === "+";
      fold?.(heading, box, box.open);
    }
    quote.replaceWith(box);
  }
}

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
  const spaceSlug = space?.slug ?? "";
  const origin = typeof location !== "undefined" ? location.origin : "";

  if (mode === "inline") {
    const tokens: Array<{ start: number; end: number; node: HTMLElement }> = [];
    for (const ref of inlineRanges(text)) {
      if (ref.kind === "mention") {
        const member = findMember(ref.handle);
        if (member) tokens.push({ start: ref.start, end: ref.end, node: renderers.mention(member) });
      } else if (renderers.channel) {
        const ch = findChannel(ref.channel);
        if (ch) tokens.push({ start: ref.start, end: ref.end, node: renderers.channel(ch, false) });
      }
    }
    if (renderers.message && spaceSlug && origin) {
      for (const item of messageLinkRanges(text, origin, spaceSlug)) {
        tokens.push({ start: item.start, end: item.end, node: renderers.message(item.link, false) });
      }
    }
    tokens.sort((a, b) => a.start - b.start);
    const preview = document.createDocumentFragment();
    let from = 0;
    for (const token of tokens) {
      if (token.start < from) continue;
      preview.append(text.slice(from, token.start), token.node);
      from = token.end;
    }
    preview.append(text.slice(from));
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
  if (emoji.length && text.includes(":")) {
    const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.data.includes(":") && !node.parentElement?.closest("code, pre, a, span")) nodes.push(node);
    }
    for (const node of nodes) {
      let start = 0;
      const parts: (string | HTMLElement)[] = [];
      for (const match of node.data.matchAll(/:([a-z0-9_+-]+):/giu)) {
        const [label, name] = match;
        const key = name.toLowerCase();
        const icon = emojiMap ? emojiMap.get(key) : emoji.find(e => e.name === key);
        if (!icon) continue;
        const img = document.createElement("img");
        img.className = "emoji";
        img.alt = img.title = label;
        img.src = fileUrl(icon.key);
        parts.push(node.data.slice(start, match.index), img);
        start = match.index + label.length;
      }
      if (start) node.replaceWith(...parts, node.data.slice(start));
    }
  }

  for (const link of fragment.querySelectorAll("a")) {
    if (link.closest("[data-channel], [data-message-ref]")) continue;
    const href = link.getAttribute("href") ?? "";
    const messageLink = spaceSlug && origin ? parseMessageLink(href, origin, spaceSlug) : null;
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
    // An item opens over what someone is reading, like a page opens beside it.
    if (/^\?(page|item)=[a-f0-9]{16}$/.test(href)) {
      if (!interactive) toPreviewSpan(link);
      else {
        link.dataset.sveltekitReplacestate = "";
        link.dataset.sveltekitReset = "false";
      }
      continue;
    }
    if (/^mailto:/i.test(href)) {
      if (!interactive) toPreviewSpan(link);
      continue;
    }
    // The room turns these into the lists or the itinerary.
    if (/^\?(list=[a-f0-9]{16}|itinerary)$/.test(href)) {
      if (!interactive) toPreviewSpan(link);
      continue;
    }
    if (!/^https?:\/\//i.test(href)) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    if (!interactive) {
      toPreviewSpan(link);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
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

  if (mode === "article" || mode === "full") {
    dressTables(fragment);
    dressCallouts(fragment, renderers.fold);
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
