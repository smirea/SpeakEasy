import type { Member } from "@repo/shared";
import type { Room } from "./room.svelte.ts";
import DOMPurify from "dompurify";
import { Marked } from "marked";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Never put authored tags or image URLs into the HTML parser, even transiently.
const parser = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => `<span>${escape(text)}</span>`,
    image: ({ text }) => `<span>${escape(text)}</span>`,
    // Keep Markdown's escaped @ separate from the following handle.
    text: token => token.type === "escape" && token.text === "@" ? "<span>@</span>" : false,
  },
});

const labels = /(?<![\p{L}\p{N}_@])@([a-z0-9-]+)(?![\p{L}\p{N}_@-])|:([a-z0-9_+-]+):/giu;

// The native editor keeps the syntax intact. Show the same identities while composing
// without constructing a sanitized DOM or loading images for every keystroke.
export function mentionedMembers(text: string, members: Member[]) {
  const found = new Set<Member>();
  if (text.includes("@")) {
    parser.walkTokens(parser.lexer(text), token => {
      if (token.type === "link" || token.type === "image") token.tokens = [];
      if (token.type !== "text" || token.tokens) return;
      for (const [, handle] of token.text.matchAll(labels)) {
        const member = handle && members.find(m => m.handle === handle.toLowerCase());
        if (member) found.add(member);
      }
    });
  }
  return [...found];
}

export function markdown(
  text: string,
  { members, emoji, fileUrl }: Pick<Room, "members" | "emoji" | "fileUrl">,
  mention: (member: Member) => HTMLElement,
  article: boolean,
  inline: boolean,
) {
  if (inline && !text.includes("@")) return document.createTextNode(text);
  const fragment = DOMPurify.sanitize(parser.parse(text, { async: false, breaks: !article }), {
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
    ALLOWED_ATTR: ["href", "title", "align", "start", "disabled", "type", "checked"],
  });

  if (!fragment) return document.createTextNode(text);
  if (inline) {
    for (const br of fragment.querySelectorAll("br")) br.replaceWith("\n");
  }
  // Match before unwrapping relative and mail links so their labels stay intact.
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  const preview: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (inline) preview.push(node);
    if (!node.parentElement?.closest("code, pre, a, span") && /[@:]/.test(node.data)) nodes.push(node);
  }
  // A preview can sit inside a button. Retain the text, never nested links or controls.
  if (inline) fragment.replaceChildren(...preview);
  for (const node of nodes) {
    let start = 0;
    const parts: (string | HTMLElement)[] = [];
    for (const match of node.data.matchAll(labels)) {
      const [label, handle, name] = match;
      const member = handle && members.find(m => m.handle === handle.toLowerCase());
      const icon = name && emoji.find(e => e.name === name);
      let replacement: HTMLElement;
      if (member) {
        replacement = mention(member);
      } else if (icon && !inline) {
        const img = document.createElement("img");
        img.className = "emoji";
        img.alt = img.title = label;
        img.src = fileUrl(icon.key);
        replacement = img;
      } else continue;
      parts.push(node.data.slice(start, match.index), replacement);
      start = match.index + label.length;
    }
    if (start) node.replaceWith(...parts, node.data.slice(start));
  }

  if (inline) return fragment;
  for (const link of fragment.querySelectorAll("a")) {
    if (!/^https?:\/\//i.test(link.getAttribute("href") ?? "")) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  for (const pre of fragment.querySelectorAll("pre")) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Copy";
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent.replace(/\n$/, ""));
        button.textContent = "Copied";
      } catch {
        button.textContent = "Copy failed";
      }
      setTimeout(() => (button.textContent = "Copy"), 1800);
    };
    const block = document.createElement("div");
    block.className = "code-block";
    pre.replaceWith(block);
    block.append(button, pre);
  }
  return fragment;
}
