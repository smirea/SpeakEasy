import type { Part, PartOf } from "./blocks.ts";
import { markdownParser, type MarkdownToken, type MarkdownTokens } from "./markdown.ts";

/**
 * How a page is laid out, from nothing but its Markdown. An agent writes a table, and what the table holds decides
 * whether people see key numbers, a bill, a choice or records. Every client draws the same looks in its own way.
 */
export type TableLook =
  /** One row: each cell is a key number over its name. */
  | { kind: "facts" }
  /** Names with an amount each. With a total, every amount also has its share of the largest one. */
  | { kind: "bill"; total?: number; shares?: (number | undefined)[] }
  /** Each column is a choice and each row a fact about it. */
  | { kind: "choices"; pick?: number; need: number }
  /** Each row is one thing. Without `need` pixels its facts stand under its name instead of beside it. */
  | { kind: "records"; pick?: number; verdict?: number; need: number };
export type TableCell = { text: string; bold: boolean };

const amount = /^(?:[~≈<>+−-]\s?)?(?:[A-Z]{0,3}[$€£¥₹]\s?)?\d[\d.,\s]*(?:[–-]\s?[$€£¥₹]?\d[\d.,]*)?\s?(?:[A-Z]{3}|[€£%])?$/;
const verdicts = /^(verdict|our take|take|pick|recommendation)$/i;
const sums = /^(total|together|altogether|sum|all in)\b/i;
/** The amount a cell starts with, without the words after a comma. */
const amountOf = (text: string) => {
  const first = text.split(/,\s+(?=\D)/)[0].trim();
  if (!amount.test(first)) return;
  // A range counts as its middle.
  const ends = first.split(/(?<=\d\s?)[–-]/);
  return {
    value: ends.reduce((sum, end) => sum + parseFloat(end.replace(/[^\d.]/g, "")), 0) / ends.length,
    unit: ends.map(end => end.replace(/[\d.,\s~≈]/g, "")).find(Boolean) ?? "",
  };
};
/** What a cell says after its amount, such as "with insurance" in `2,050 MXN, with insurance`. */
export function amountRest(text: string) {
  const found = amountOf(text), at = found ? text.search(/,\s+(?=\D)/) : -1;
  return at < 0 ? undefined : at;
}

/** The first row is the head. */
export function tableLook(rows: TableCell[][]): TableLook {
  const [head, ...body] = rows, columns = head.length, last = body.length - 1;
  const long = (cell: TableCell | undefined) => cell?.text.length ?? 0;
  if (body.length === 1 && columns > 1 && columns <= 6 && head.every(long) && body[0].every(cell => long(cell) <= 40)) return { kind: "facts" };
  const amounts = body.map(row => amountOf(row[1]?.text ?? ""));
  if (columns === 2 && body.length > 1 && amounts.filter(Boolean).length * 4 >= body.length * 3) {
    const total = body[last][0].bold || sums.test(body[last][0].text) ? last : undefined;
    const same = total !== undefined && amounts.every(one => !one || one.unit === amounts[total]?.unit);
    const most = Math.max(...amounts.map((one, i) => (i === total ? 0 : (one?.value ?? 0))));
    return { kind: "bill", ...(total !== undefined && { total }), ...(same && most > 0 && { shares: amounts.map((one, i) => (i === total || !one ? undefined : one.value / most)) }) };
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

export type PageSection = { title?: string; intro?: string; parts: { part: Part; index: number }[] };
export type PageLayout = {
  /** The picture a page opens with, and the words and key numbers that stand on it. */
  cover?: { photos: PartOf<"photos">["photos"]; lead?: string; facts?: string };
  sections: PageSection[];
};

const isShort = (text: string, most: number) => text.length <= most;
function lex(text: string) {
  return markdownParser.lexer(text) as MarkdownToken[];
}
const join = (tokens: MarkdownToken[]) => tokens.map(token => token.raw).join("").trim();

/**
 * A page in sections, one per `##`. The words a section opens with are its introduction when something follows them, so a
 * wide window can put both beside what they introduce. `index` is where a part stands in `parts`.
 */
export function layoutPage(parts: Part[]): PageLayout {
  const layout: PageLayout = { sections: [] };
  let at = 0, opening: MarkdownToken[] | undefined;
  if (parts[0]?.kind === "photos") {
    layout.cover = { photos: parts[0].photos };
    at = 1;
    if (parts[1]?.kind === "text") {
      const tokens = lex(parts[1].text);
      const gap = () => { while (tokens[0]?.type === "space") tokens.shift(); };
      gap();
      if (tokens[0]?.type === "paragraph" && isShort(tokens[0].raw, 420)) {
        layout.cover.lead = tokens.shift()!.raw.trim();
        gap();
        const next = tokens.at(0);
        if (next?.type === "table" && tableLook(tableCells(next)).kind === "facts") layout.cover.facts = tokens.shift()!.raw.trim();
        opening = tokens;
      }
    }
  }
  let section: PageSection = { parts: [] };
  const close = () => {
    if (section.title || section.parts.length) layout.sections.push(section);
  };
  for (let index = at; index < parts.length; index++) {
    const part = parts[index];
    if (part.kind !== "text") {
      section.parts.push({ part, index });
      continue;
    }
    let run: MarkdownToken[] = [];
    const flush = () => {
      const text = join(run);
      if (text) section.parts.push({ part: { kind: "text", text }, index });
      run = [];
    };
    for (const token of (index === 1 && opening) || lex(part.text)) {
      if (token.type === "heading" && token.depth === 2) {
        flush();
        close();
        section = { title: token.raw.trim(), parts: [] };
      } else run.push(token);
    }
    flush();
  }
  close();
  for (const one of layout.sections) {
    const [first, ...rest] = one.parts;
    if (!one.title || first?.part.kind !== "text") continue;
    const tokens = lex(first.part.text), end = tokens.findIndex(token => token.type !== "paragraph" && token.type !== "space");
    const intro = join(end < 0 ? tokens : tokens.slice(0, end)), after = end < 0 ? "" : join(tokens.slice(end));
    if (!intro || !isShort(intro, 460) || (!after && !rest.length)) continue;
    one.intro = intro;
    one.parts = [...(after ? [{ part: { kind: "text" as const, text: after }, index: first.index }] : []), ...rest];
  }
  return layout;
}
