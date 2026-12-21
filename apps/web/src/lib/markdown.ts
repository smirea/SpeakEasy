import { findCurrencies, hasHandle, matchLeadingEquivalent, mentionRanges, type CurrencyMatch, type Emoji, type Member } from "@repo/shared";
import type { Room } from "./room.svelte.ts";
import DOMPurify from "dompurify";
import { Marked, Renderer } from "marked";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const parser = new Marked({
  gfm: true,
  tokenizer: {
    // Only double tildes strike through text; single tildes are common in approximate prices like `~$50 ... ~$80`.
    del(src) {
      const cap = /^~~(?=\S)([\s\S]*?\S)~~(?!~)/.exec(src);
      if (cap) {
        return { type: "del", raw: cap[0], text: cap[1], tokens: this.lexer.inlineTokens(cap[1]) };
      }
      return undefined;
    },
  },
  renderer: {
    html: ({ text }) => `<span>${escape(text)}</span>`,
  },
});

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
  mentionRanges(text, {
    tokens,
    onText(token, mentions) {
      // Mark only literal source mentions, before the browser decodes entities.
      const render = (part: string) => renderer.text({ type: "text", raw: part, text: part });
      let html = "";
      let from = 0;
      for (const { start, end } of mentions) {
        html += render(token.raw.slice(from, start));
        html += `<span data-mention>${escape(token.raw.slice(start, end))}</span>`;
        from = end;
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

type MarkdownRoom = Pick<Room, "members" | "emoji" | "fileUrl"> & {
  memberByHandle?: Map<string, Member>;
  emojiMap?: Map<string, Emoji>;
};

export function markdown(
  text: string,
  { members, emoji, fileUrl, memberByHandle, emojiMap }: MarkdownRoom,
  mention: (member: Member) => HTMLElement,
  article: boolean,
  inline: boolean,
  price?: (match: CurrencyMatch, insideLink: boolean) => HTMLElement,
) {
  const findMember = (handle: string) =>
    memberByHandle ? memberByHandle.get(handle) : members.find(m => hasHandle(m, handle));

  if (inline) {
    const preview = document.createDocumentFragment();
    let from = 0;
    for (const { start, end, handle } of mentionRanges(text)) {
      const member = findMember(handle);
      if (!member) continue;
      preview.append(text.slice(from, start), mention(member));
      from = end;
    }
    preview.append(text.slice(from));
    return preview;
  }

  const fragment = sanitizedFragment(text, article);
  if (!(fragment instanceof DocumentFragment)) return fragment;

  for (const label of fragment.querySelectorAll("span[data-mention]")) {
    const handle = label.textContent.slice(1).toLowerCase();
    const member = findMember(handle);
    label.replaceWith(member ? mention(member) : label.textContent);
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
    const href = link.getAttribute("href") ?? "";
    if (/^\?page=[a-f0-9]{16}$/.test(href)) {
      link.dataset.sveltekitReplacestate = "";
      link.dataset.sveltekitReset = "false";
      continue;
    }
    if (/^mailto:/i.test(href)) continue;
    // The room turns these into the lists view.
    if (/^\?(list|item)=[a-f0-9]{16}$/.test(href)) continue;
    if (!/^https?:\/\//i.test(href)) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  if (price && /\d/.test(text)) {
    const priceWalker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
    const priceNodes: Text[] = [];
    while (priceWalker.nextNode()) {
      const node = priceWalker.currentNode as Text;
      if (!/\d/.test(node.data)) continue;
      if (node.parentElement?.closest("code, pre, [data-mention], [data-price]")) continue;
      const anchor = node.parentElement?.closest("a");
      if (anchor && /^https?:\/\//i.test(anchor.textContent.trim())) continue;
      priceNodes.push(node);
    }
    for (const node of priceNodes) {
      if (!node.isConnected && !node.parentNode) continue;
      const matches = findCurrencies(node.data);
      if (!matches.length) continue;
      // Handle bold/italic primary price followed immediately by a sibling bracketed equivalent, e.g. `**MXN 10,650** (~$533)`.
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
        const consumed = matchLeadingEquivalent(sibling.data, last.currency, last.unit);
        if (consumed > 0) {
          last.raw += sibling.data.slice(0, consumed);
          last.collapsed = true;
          sibling.data = sibling.data.slice(consumed);
        }
      }
      const insideLink = !!parent?.closest("a");
      let start = 0;
      const parts: (string | HTMLElement)[] = [];
      for (const match of matches) {
        if (match.start > start) parts.push(node.data.slice(start, match.start));
        const el = price(match, insideLink);
        el.dataset.price = "";
        parts.push(el);
        start = match.end;
      }
      if (start < node.data.length) parts.push(node.data.slice(start));
      node.replaceWith(...parts);
    }
  }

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
  return fragment;
}
