import { detailSpecs } from "./itemTypes.ts";
import { isDate } from "./itinerary.ts";
import { markdownLink, markdownParser, type MarkdownTokens } from "./markdown.ts";

/**
 * A message or page is Markdown with blocks. This splits one into what each client draws itself: runs of plain Markdown,
 * and blocks that show live items, photos, polls, charts or an agent's own HTML. `docs/blocks.md` describes the format.
 */
export const itemViews = ["strip", "rows", "map", "compare", "days"] as const;
export type ItemView = (typeof itemViews)[number];

/** One line of an items block: a saved item, another place or page by its link, or a plain step. */
export type DocRow = { item?: string; href?: string; name: string; note?: string; time?: string };
export type DocGroup = { title?: string; entries: DocRow[] };
export type Part =
  | { kind: "text"; text: string }
  | {
    kind: "items"; view: ItemView; groups: DocGroup[];
    /** Shows a whole list when the block names nothing itself, and takes in links that aren't items yet. */
    list?: string;
    /** Facts to compare, by name, instead of the ones its type leads with. */
    show?: string[];
    /** Days beside a map of their stops. */
    map?: true; from?: string; to?: string;
  }
  | { kind: "photos"; photos: { src: string; alt: string }[] }
  | { kind: "poll"; id?: string; several: boolean; question: string; choices: string[] }
  | { kind: "chart"; shape: "bar" | "line"; unit?: string; labels: string[]; series: { name: string; values: (number | null)[] }[] }
  | { kind: "chart"; shape: "bar" | "line"; show: string; groups: DocGroup[] }
  | { kind: "html"; key?: string; html?: string; title?: string; height?: number };
export type PartOf<K extends Part["kind"]> = Extract<Part, { kind: K }>;
export type Doc = { parts: Part[]; problems: string[] };

type Line = { text: string; start: number };
type EntrySpan = { row: DocRow; start: number; end: number; linked: boolean };
type Raw = { name: string; args: string; options: ReturnType<typeof options>; body: string; start: number; end: number; entries: EntrySpan[] };
export type SourceBlock = Raw & { part: Part };
type Parsed = Doc & { text: string; blocks: SourceBlock[] };

const opens = /^:::[ \t]*([a-z]+)[ \t]*(.*?)[ \t]*$/;
const closes = /^:::[ \t]*$/;
const fence = /^ {0,3}(`{3,}|~{3,})/;

function lines(text: string): Line[] {
  let start = 0;
  return text.split("\n").map(line => {
    const at = start;
    start += line.length + 1;
    return { text: line.replace(/\r$/, ""), start: at };
  });
}

/** Finds the blocks without reading them. Code fences can show `:::` as an example. */
function scan(text: string) {
  const found: Raw[] = [], problems: string[] = [];
  const all = lines(text);
  let code = "", open: { line: Line; name: string; args: string } | undefined;
  for (const line of all) {
    if (open) {
      if (closes.test(line.text)) {
        const bodyStart = text.indexOf("\n", open.line.start) + 1;
        found.push({ name: open.name, args: open.args, options: options(open.args), body: text.slice(bodyStart, line.start), start: open.line.start, end: line.start + line.text.length, entries: [] });
        open = undefined;
      } else if (open.name !== "html" && opens.test(line.text)) {
        problems.push(`The ${open.name} block isn’t closed before “${line.text.trim()}”. End it with a line that says only :::`);
        const [, name, args] = opens.exec(line.text)!;
        open = { line, name, args };
      }
      continue;
    }
    const mark = fence.exec(line.text)?.[1];
    if (mark && !code) code = mark;
    else if (mark && mark[0] === code[0] && mark.length >= code.length && line.text.trim() === mark) code = "";
    if (code || mark) continue;
    const match = opens.exec(line.text);
    if (match) open = { line, name: match[1], args: match[2] };
    else if (closes.test(line.text)) problems.push("There is a ::: that closes nothing. Remove it.");
  }
  if (open) problems.push(`The ${open.name} block isn’t closed. End it with a line that says only :::`);
  return { found, problems };
}

function options(args: string) {
  const values: Record<string, string> = {}, words: string[] = [], tokens: { key?: string; text: string }[] = [];
  for (const [text, key, quoted, plain, word] of args.matchAll(/([a-z]+)=(?:"([^"]*)"|(\S+))|(\S+)/g)) {
    tokens.push({ key, text });
    if (key) values[key] = quoted ?? plain;
    else words.push(word);
  }
  return { values, words, tokens };
}

const link = /\[((?:[^\]\\]|\\.)*)\]\((<[^>]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/;
const bullet = /^\s{0,3}(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;
const itemHref = /^\?item=([a-f0-9]{16})$/;
const clean = (text: string) => text.replace(/\\([[\]()\\*_])/g, "$1").replace(/\*\*|__/g, "").trim();

function entry(text: string, offset: number, spans?: EntrySpan[], timed = true): DocRow {
  const time = timed && /^(\d{1,2}):(\d{2})\s+(?:[-–—·]\s+)?/.exec(text);
  const rest = time ? text.slice(time[0].length) : text;
  const found = link.exec(rest);
  const start = offset + text.length - rest.length;
  const at = time ? { time: time[1].padStart(2, "0") + ":" + time[2] } : undefined;
  if (!found) {
    const [name, ...note] = rest.split(/\s+[—–]\s+/);
    const row = { ...at, name: clean(name), ...(note.length && { note: note.join(" — ").trim() }) };
    spans?.push({ row, start, end: start + name.length, linked: false });
    return row;
  }
  const href = found[2].replace(/^<|>$/g, "");
  const note = (rest.slice(0, found.index) + rest.slice(found.index + found[0].length)).replace(/^[\s*_]*(?:[-–—:·]\s*)?/, "").trim();
  const item = itemHref.exec(href)?.[1];
  const row: DocRow = { ...at, ...(item ? { item } : markdownLink(href) && { href }), name: clean(found[1]), ...(note && { note }) };
  if (row.href) {
    const end = start + found.index + found[0].length - 1;
    spans?.push({ row, start: end - found[2].length, end, linked: true });
  }
  return row;
}

function groups(body: string, spans?: EntrySpan[], timed = true) {
  const all: DocGroup[] = [];
  const stray: string[] = [];
  for (const { text: line, start } of lines(body)) {
    if (!line.trim()) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      all.push({ title: clean(heading[1]), entries: [] });
      continue;
    }
    const row = bullet.exec(line);
    if (row) {
      if (!all.length) all.push({ entries: [] });
      all.at(-1)!.entries.push(entry(row[1], start + line.length - row[1].length, spans, timed));
      continue;
    }
    // A wrapped reason carries on from the line above.
    const last = all.at(-1)?.entries.at(-1);
    if (last && /^\s/.test(line)) last.note = [last.note, line.trim()].filter(Boolean).join(" ");
    else stray.push(line.trim());
  }
  return { groups: all, stray };
}

/** What `show=` can name, besides a label from an item's own extras. */
export const factKeys = ["price", "pricePerPerson", "priceLevel", "rating", "reviews", "place", "votes", ...Object.keys(detailSpecs)];
function shown(value: string | undefined) {
  const names = value?.split(",").map(name => name.trim()).filter(Boolean).map(name => {
    const camel = name.replace(/[-_ ]([a-z])/g, (_, letter: string) => letter.toUpperCase());
    return factKeys.find(key => key.toLowerCase() === camel.toLowerCase()) ?? name;
  });
  return names?.length ? names : undefined;
}

const known: Record<string, readonly string[]> = {
  items: ["list", "show", "from", "to"], poll: ["id"], chart: ["unit", "show"], html: ["key", "title", "height"],
};

function number(text: string) {
  const value = text.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return value && Number.isFinite(Number(value)) ? Number(value) : null;
}

function read(raw: Raw, at: string): { part?: Part; problems: string[] } {
  const problems: string[] = [];
  const { values, words } = raw.options;
  const allowed = Object.hasOwn(known, raw.name) && known[raw.name];
  if (!allowed) return { problems: [`${at}: there is no “${raw.name}” block. Use ${Object.keys(known).join(", ")}.`] };
  const choice = words[0];
  for (const key of Object.keys(values)) if (!allowed.includes(key))
    problems.push(`${at}: it has no option “${key}”.${allowed.length ? ` Use ${allowed.join(", ")}.` : ""}`);
  const oneOf = <T extends string>(all: readonly T[], fallback: T): T => {
    if (!choice) return fallback;
    if ((all as readonly string[]).includes(choice)) return choice as T;
    problems.push(`${at}: “${choice}” isn’t one of ${all.join(", ")}.`);
    return fallback;
  };
  switch (raw.name) {
    case "items": {
      const view = oneOf(itemViews, "rows");
      const { groups: found, stray } = groups(raw.body, raw.entries);
      for (const line of stray) problems.push(`${at}: “${line.slice(0, 60)}” isn’t a list row or a ### heading. Put prose outside the block.`);
      for (const key of ["from", "to"] as const) if (values[key] && !isDate(values[key])) problems.push(`${at}: ${key}=${values[key]} isn’t a date like 2027-01-03.`);
      if (values.from && values.to && values.from > values.to) problems.push(`${at}: it ends before it starts.`);
      if (values.list && !/^[a-f0-9]{16}$/.test(values.list)) problems.push(`${at}: list=${values.list} isn’t a list ID.`);
      const entries = found.flatMap(group => group.entries);
      const seen = new Set<string>();
      for (const { item, name } of view === "days" ? [] : entries) {
        if (item && seen.has(item)) problems.push(`${at}: ${name} is there twice.`);
        if (item) seen.add(item);
      }
      if (!entries.length && !values.list && view !== "days") problems.push(`${at}: it’s empty. Add rows like - [Name](?item=ID), or list=ID for a whole list.`);
      const show = shown(values.show);
      return {
        problems,
        part: {
          kind: "items", view, groups: found, ...(values.list && { list: values.list }), ...(show && { show }),
          ...(view === "days" && words.includes("map") && { map: true as const }), ...(values.from && { from: values.from }), ...(values.to && { to: values.to }),
        },
      };
    }
    case "poll": {
      const several = oneOf(["one", "several"], "one") === "several";
      // A time is part of what someone chooses.
      const { groups: found, stray } = groups(raw.body, undefined, false);
      const choices = found.flatMap(group => group.entries.map(({ name, note }) => [name, note].filter(Boolean).join(" — ")));
      const question = [...stray, ...found.flatMap(group => group.title ?? [])].join(" ");
      if (!question) problems.push(`${at}: it needs a question on its first line.`);
      if (choices.length < 2) problems.push(`${at}: it needs at least two choices, one per - line.`);
      if (new Set(choices).size < choices.length) problems.push(`${at}: two choices are the same.`);
      return { problems, part: { kind: "poll", several, question, choices, ...(values.id && { id: values.id }) } };
    }
    case "chart": {
      const shape = oneOf(["bar", "line"], "bar");
      if (values.show) {
        const { groups: found } = groups(raw.body), [show] = shown(values.show) ?? [];
        if (!show) return { problems: [...problems, `${at}: show= names no fact.`] };
        if (!found.some(group => group.entries.some(row => row.item))) problems.push(`${at}: with show=, list the items to chart, like - [Name](?item=ID).`);
        return { problems, part: { kind: "chart", shape, show, groups: found } };
      }
      const table = markdownParser.lexer(raw.body).find((token): token is MarkdownTokens.Table => token.type === "table");
      if (!table || table.header.length < 2 || !table.rows.length) {
        problems.push(`${at}: it needs a Markdown table: names in the first column, numbers in the others.`);
        return { problems };
      }
      const series = table.header.slice(1).map((head, i) => ({ name: clean(head.text), values: table.rows.map(row => number(row[i + 1]?.text ?? "")) }));
      if (series.every(one => one.values.every(value => value === null))) problems.push(`${at}: the table has no numbers to draw.`);
      return { problems, part: { kind: "chart", shape, labels: table.rows.map(row => clean(row[0].text)), series, ...(values.unit && { unit: values.unit }) } };
    }
    default: {
      const height = Number(values.height) || undefined;
      if (values.key ? !/^[\w.-]+$/.test(values.key) : !raw.body.trim()) problems.push(`${at}: it’s empty.`);
      return {
        problems,
        part: {
          kind: "html", ...(values.key ? { key: values.key } : { html: raw.body }), ...(values.title && { title: values.title }),
          ...(height && { height: Math.min(2000, Math.max(48, Math.round(height))) }),
        },
      };
    }
  }
}

const picture = /!\[([^\]]*)\]\((<[^>]*>|[^\s)]+)(?:\s+"[^"]*")?\)/g;
/** Splits prose at paragraphs that are only pictures. Each becomes a gallery, or one large photo. */
function prose(text: string): Part[] {
  if (!text.trim()) return [];
  if (!text.includes("![")) return [{ kind: "text", text: text.replace(/^\n+|\n+$/g, "") }];
  const parts: Part[] = [];
  let words: string[] = [], code = "";
  const flush = () => {
    const joined = words.join("\n\n").replace(/^\n+|\n+$/g, "");
    if (joined.trim()) parts.push({ kind: "text", text: joined });
    words = [];
  };
  for (const paragraph of text.split(/\n[ \t]*\n/)) {
    const photos = [...paragraph.matchAll(picture)].map(([, alt, src]) => ({ src: src.replace(/^<|>$/g, ""), alt: alt.trim() }));
    if (!code && photos.length && !paragraph.replace(picture, "").trim()) {
      flush();
      const last = parts.at(-1);
      if (last?.kind === "photos") last.photos.push(...photos);
      else parts.push({ kind: "photos", photos });
      continue;
    }
    for (const line of paragraph.split("\n")) {
      const mark = fence.exec(line)?.[1];
      if (mark && !code) code = mark;
      else if (mark && mark[0] === code[0] && mark.length >= code.length) code = "";
    }
    words.push(paragraph);
  }
  flush();
  return parts;
}

const parsed = new Map<string, Parsed>();
/** The same text gives the same object, so a client can compare parts instead of drawing them again. */
export function parseDoc(text: string): Parsed {
  if (!text.includes(":::") && !text.includes("![")) return { text, parts: text.trim() ? [{ kind: "text", text }] : [], problems: [], blocks: [] };
  const hit = parsed.get(text);
  if (hit) return hit;
  const { found, problems } = scan(text);
  const blocks: SourceBlock[] = [];
  const parts: Part[] = [];
  let from = 0;
  found.forEach((raw, i) => {
    const { part, problems: more } = read(raw, `Block ${i + 1} (${raw.name})`);
    problems.push(...more);
    // What isn't a block stays the text someone typed.
    if (!part) return;
    parts.push(...prose(text.slice(from, raw.start)), part);
    blocks.push({ ...raw, part });
    from = raw.end;
  });
  parts.push(...prose(text.slice(from)));
  const doc = { text, parts, problems, blocks };
  parsed.set(text, doc);
  if (parsed.size > 200) parsed.delete(parsed.keys().next().value!);
  return doc;
}

/** Rewrites blocks in place and leaves everything between them exactly as written. Returning undefined keeps one. */
export function rewriteBlocks(source: string | Parsed, change: (block: SourceBlock, index: number) => { args?: string; body?: string } | undefined) {
  let result = "", from = 0;
  const { text, blocks } = typeof source === "string" ? parseDoc(source) : source;
  blocks.forEach((raw, i) => {
    const next = change(raw, i);
    if (!next) return;
    const args = (next.args ?? raw.args).trim(), body = next.body ?? raw.body;
    result += text.slice(from, raw.start) + `:::${raw.name}${args ? " " + args : ""}\n${body}${body && !body.endsWith("\n") ? "\n" : ""}:::`;
    from = raw.end;
  });
  return result + text.slice(from);
}

/** Replaces only a link destination or a bare name, preserving times, bullets and reasons. */
export function replaceEntryLinks(block: SourceBlock, replace: (row: DocRow) => string | undefined) {
  const { body, entries } = block;
  let result = "", from = 0;
  for (const { row, start, end, linked } of entries) {
    const next = replace(row);
    if (!next) continue;
    result += body.slice(from, start) + (linked ? next : `[${body.slice(start, end)}](${next})`);
    from = end;
  }
  return result + body.slice(from);
}

/** What a document says without its blocks, for previews, search and notifications. */
export function docText(text: string) {
  return parseDoc(text).parts.map(part => {
    switch (part.kind) {
      case "text": return part.text;
      case "items": return part.groups.flatMap(group => group.entries.map(({ name }) => name)).join(", ");
      case "poll": return part.question;
      case "photos": return part.photos.length === 1 ? "Photo" : `${part.photos.length} photos`;
      case "chart": return "Chart";
      case "html": return part.title ?? "";
    }
  }).filter(Boolean).join("\n\n");
}

/** The stored HTML a document points at. */
export function htmlKeys(text: string) {
  return parseDoc(text).parts.flatMap(part => (part.kind === "html" && part.key ? [part.key] : []));
}
