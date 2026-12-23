import { Marked } from "marked";

export type { MarkedToken as MarkdownToken, Tokens as MarkdownTokens } from "marked";

/** The Markdown dialect of messages and pages, for every client that renders them. */
export const markdownParser = new Marked({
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
});

/** Whether a link shows its own address, so a client may replace the label with the page's title. */
export function isSameUrlText(label: string, href: string) {
  const trimmed = label.trim();
  if (trimmed === href.trim()) return true;
  const candidate = /^www\./i.test(trimmed) ? "http://" + trimmed : trimmed;
  try {
    return new URL(candidate).href === new URL(href).href;
  } catch {
    return false;
  }
}

/** Destinations Markdown and item rows can open after resolving workspace-specific message links. */
export function markdownLink(href: string) {
  if (/^https?:\/\//i.test(href)) return "web";
  if (/^mailto:/i.test(href)) return "mail";
  if (/^\?(page|item)=[a-f0-9]{16}$/.test(href)) return "detail";
  if (/^\?(list=[a-f0-9]{16}|itinerary)$/.test(href)) return "trip";
}
