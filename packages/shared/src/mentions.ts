import { marked } from "marked";

const handle = /(?<![\p{L}\p{N}_@])@([a-z0-9-]+)(?![\p{L}\p{N}_@-])/giu;

export function mentionRanges(text: string) {
  const matches = Array.from(text.matchAll(handle), m => ({
    start: m.index, end: m.index + m[0].length, handle: m[1].toLowerCase(),
  }));
  if (!matches.length) return matches;

  // Marked doesn't retain source positions. Tag each @ before lexing so that two
  // identical handles in prose and a code sample cannot wake the wrong agent.
  const prose = new Set<number>();
  const indexed = text.replaceAll("@", (_, offset) => `@${offset}-`);
  marked.walkTokens(marked.lexer(indexed), token => {
    if (token.type === "link" || token.type === "image") token.tokens = [];
    if (token.type !== "text" || token.tokens) return;
    for (const m of token.text.matchAll(/@(\d+)-/g)) prose.add(Number(m[1]));
  });
  return matches.filter(m => prose.has(m.start));
}
