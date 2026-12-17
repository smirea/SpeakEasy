import type { Emoji, Member } from "@repo/shared";
import DOMPurify from "dompurify";
import { Marked } from "marked";

function escape(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Never put authored tags or image URLs into the HTML parser, even transiently.
const parser = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text),
  },
});

export function markdown(
  text: string,
  members: Member[],
  emoji: Emoji[],
  fileUrl: ((key: string) => string) | undefined,
  article: boolean,
) {
  const fragment = DOMPurify.sanitize(parser.parse(text, { async: false, breaks: !article }), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "p",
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
  for (const link of fragment.querySelectorAll("a")) {
    if (!/^https?:\/\//i.test(link.getAttribute("href") ?? "")) {
      link.replaceWith(...link.childNodes);
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest("code, pre, a") && /[@:]/.test(node.data)) nodes.push(node);
  }
  for (const node of nodes) {
    let start = 0;
    const parts: (string | HTMLElement)[] = [];
    for (const match of node.data.matchAll(/(?<![\p{L}\p{N}_@])@([a-z0-9-]+)|:([a-z0-9_+-]+):/giu)) {
      const [label, handle, name] = match;
      const member = handle && members.find(m => m.handle === handle.toLowerCase());
      const icon = name && emoji.find(e => e.name === name);
      let replacement: HTMLElement;
      if (member) {
        replacement = document.createElement("span");
        replacement.className = "mention";
        replacement.textContent = label;
        replacement.title = member.name;
      } else if (icon && fileUrl) {
        const img = document.createElement("img");
        img.alt = img.title = label;
        img.src = fileUrl(icon.key);
        replacement = img;
      } else continue;
      parts.push(node.data.slice(start, match.index), replacement);
      start = match.index + label.length;
    }
    if (start) node.replaceWith(...parts, node.data.slice(start));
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
