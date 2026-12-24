import type { Part, PartOf } from "./blocks.ts";
import { findCurrencies } from "./currency.ts";
import { markdownParser, type MarkdownToken, type MarkdownTokens } from "./markdown.ts";

/**
 * How a page is laid out, from nothing but its Markdown. An agent writes a table, and what the table holds decides
 * whether people see key numbers, a bill, a choice or records. Every client draws the same looks in its own way.
 */
export type TableLook =
  /** One row: each cell is a key number over its name. */
  | { kind: "facts" }
  /** Prices that add up to a total. In one currency, each also has its share of the largest one. */
  | { kind: "bill"; total: number; shares?: (number | undefined)[] }
  /** Each column is a choice and each row a fact about it. */
  | { kind: "choices"; pick?: number; need: number }
  /** Each row is one thing. Without `need` pixels its facts stand under its name instead of beside it. */
  | { kind: "records"; pick?: number; verdict?: number; need: number };
export type TableCell = { text: string; bold: boolean };

const verdicts = /^(verdict|our take|take|pick|recommendation)$/i;
const sums = /^(total|together|altogether|sum|all in)\b/i;
const beforeWords = (text: string) => text.split(/,\s+(?=\D)/)[0].trim();
/** The price a cell starts with, without the words after a comma. A range counts as its middle. */
function priceOf(text: string) {
  const first = beforeWords(text), [price] = findCurrencies(first);
  return price?.raw === first ? { value: (price.amount + (price.max ?? price.amount)) / 2, currency: price.currency } : undefined;
}
/** Where the words after an amount start, such as ", with insurance" in `2,050 MXN, with insurance`. */
export function amountRest(text: string) {
  const at = text.search(/,\s+(?=\D)/);
  return at > 0 && (priceOf(text) || /^[~≈<>+−-]?\s?\d[\d.,\s–-]*%?$/.test(beforeWords(text))) ? at : undefined;
}

/** The first row is the head. */
export function tableLook(rows: TableCell[][]): TableLook {
  const [head, ...body] = rows, columns = head.length, last = body.length - 1;
  const long = (cell: TableCell | undefined) => cell?.text.length ?? 0;
  if (body.length === 1 && columns > 1 && columns <= 6 && head.every(long) && body[0].every(cell => long(cell) <= 40)) return { kind: "facts" };
  const prices = body.map(row => priceOf(row[1]?.text ?? ""));
  if (columns === 2 && body.length > 1 && prices.filter(Boolean).length * 4 >= body.length * 3) {
    const total = prices[last], parts = prices.slice(0, last), sum = parts.reduce((sum, one) => sum + (one?.value ?? 0), 0);
    const isOne = prices.every(one => !one || one.currency === total?.currency);
    // A bold last row can also be the one to take, so it has to add up or say that it does.
    if (total && (sums.test(body[last][0].text) || (body[last][0].bold && isOne && Math.abs(total.value - sum) <= sum * 0.02))) {
      const most = Math.max(...parts.map(one => one?.value ?? 0));
      return { kind: "bill", total: last, ...(isOne && most > 0 && { shares: [...parts.map(one => one && one.value / most), undefined] }) };
    }
  }
  // Wide enough that no word breaks and longer cells wrap at a comfortable length.
  const needs = (most: number) => Math.round(head.reduce((sum, _, column) => {
    const cells = rows.map(row => (row[column]?.text ?? "").slice(0, amountRest(row[column]?.text ?? "")));
    const width = Math.max(...cells.map(text => Math.min(text.length, most)), ...cells.flatMap(text => text.split(/\s+/).map(word => word.length)));
    return sum + width * 7.1 + 22;
  }, 0));
  const named = body.filter(row => row[0]?.bold).length;
  if (!long(head[0]) && named * 2 <= body.length) {
    const pick = head.findIndex((cell, i) => i > 0 && cell.bold);
    return { kind: "choices", need: needs(12), ...(pick > 0 && { pick }) };
  }
  const pick = named === 1 ? body.findIndex(row => row[0].bold) : -1, verdict = head.findIndex(cell => verdicts.test(cell.text));
  return { kind: "records", need: needs(27), ...(pick >= 0 && { pick }), ...(verdict > 0 && { verdict }) };
}

type Token = MarkdownTokens.Generic;
const words = (token: Token): string => (token.tokens?.length && token.type !== "codespan" ? token.tokens.map(words).join("") : String(token.text ?? "")).trim();
/** A cell counts as bold when all of it is. */
export const tableCells = (table: MarkdownTokens.Table): TableCell[][] =>
  [table.header, ...table.rows].map(row => row.map(({ tokens, text }) => ({ text: tokens.map(token => words(token)).join(" ").trim() || text, bold: tokens.length > 0 && tokens.every(token => token.type === "strong" || (token.type === "text" && !token.raw.trim())) })));

export type PageSection = { title?: string; intro?: string; /** Only words, which read best beside their heading. */ prose: boolean; parts: { part: Part; index: number }[] };
export type PageLayout = {
  /** The picture a page opens with, and the words and key numbers that stand on it. */
  cover?: { photos: PartOf<"photos">["photos"]; lead?: string; facts?: string };
  sections: PageSection[];
};

/** Some of a part's Markdown. `links` are the addresses the part defines at its end, which every piece of it can refer to. */
type Words = { tokens: MarkdownToken[]; links: string };
const isBlank = (token: MarkdownToken) => token.type === "space";
/** The Markdown as it was written. An indented first line keeps its indent, which makes it code. */
const write = (tokens: MarkdownToken[]) => tokens.map(token => token.raw).join("").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
const withLinks = (text: string, links: string) => (links && text.includes("[") ? `${text}\n\n${links}` : text);

/**
 * A page in sections, one per `##`. The words a section opens with are its introduction when something follows them, so a
 * wide window can put both beside what they introduce. `index` is where a part stands in `parts`.
 */
export function layoutPage(parts: Part[]): PageLayout {
  const read = (part: PartOf<"text">): Words => {
    const tokens = markdownParser.lexer(part.text) as MarkdownToken[];
    return { tokens: tokens.filter(token => token.type !== "def"), links: tokens.filter(token => token.type === "def").map(token => token.raw.trim()).join("\n") };
  };
  let cover: PageLayout["cover"], opening: Words | undefined;
  const [first, second] = parts;
  if (first?.kind === "photos") {
    cover = { photos: first.photos };
    if (second?.kind === "text") {
      const { tokens, links } = (opening = read(second));
      const next = () => { while (tokens.length && isBlank(tokens[0])) tokens.shift(); return tokens.at(0); };
      if (next()?.type === "paragraph" && tokens[0].raw.length <= 420) {
        cover.lead = withLinks(tokens.shift()!.raw.trim(), links);
        const table = next();
        if (table?.type === "table" && tableLook(tableCells(table)).kind === "facts") cover.facts = withLinks(tokens.shift()!.raw.trim(), links);
      }
    }
  }
  type Piece = { index: number } & (Words | { part: Part });
  const sections: { title?: string; pieces: Piece[] }[] = [{ pieces: [] }];
  for (const [index, part] of parts.entries()) {
    if (!index && cover) continue;
    if (part.kind !== "text") {
      sections.at(-1)!.pieces.push({ part, index });
      continue;
    }
    const { tokens, links } = (index === 1 && opening) || read(part);
    let run: Words | undefined;
    for (const token of tokens) {
      if (token.type === "heading" && token.depth === 2) {
        sections.push({ title: withLinks(token.raw.trim(), links), pieces: [] });
        run = undefined;
      } else if (run) run.tokens.push(token);
      else if (!isBlank(token)) sections.at(-1)!.pieces.push({ index, ...(run = { tokens: [token], links }) });
    }
  }
  return {
    ...(cover && { cover }),
    sections: sections.filter(({ title, pieces }) => title || pieces.length).map(({ title, pieces }) => {
      const prose = pieces.every(piece => "tokens" in piece && !piece.tokens.some(token => token.type === "table"));
      let intro: string | undefined;
      const [opener] = pieces;
      if (title && opener && "tokens" in opener) {
        const end = opener.tokens.findIndex(token => token.type !== "paragraph" && !isBlank(token)), count = end < 0 ? opener.tokens.length : end;
        const text = write(opener.tokens.slice(0, count));
        if (text && text.length <= 460 && (end >= 0 || pieces.length > 1)) {
          intro = withLinks(text, opener.links);
          pieces = [...(end >= 0 ? [{ ...opener, tokens: opener.tokens.slice(count) }] : []), ...pieces.slice(1)];
        }
      }
      return {
        ...(title && { title }), ...(intro && { intro }), prose,
        parts: pieces.map(piece => ({ index: piece.index, part: "part" in piece ? piece.part : { kind: "text" as const, text: withLinks(write(piece.tokens), piece.links) } })),
      };
    }),
  };
}
