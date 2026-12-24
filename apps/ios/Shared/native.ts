// The rules the web and the iOS app share, bundled into one script the app runs in JavaScriptCore. Everything crosses
// the boundary as JSON, and `Sources/Core/SharedScript.swift` declares the matching Swift types.
import "./url.ts";
import {
  activeLanes,
  agentHandle,
  amountRest,
  arrangeRows,
  agentSetupPrompt,
  availableHandle,
  avatarFallback,
  channelForPath,
  compareItems,
  currencyOptions,
  dateParts,
  defaultItemType,
  displayCurrencyMatch,
  displayDistanceMatch,
  displayTemperatureMatch,
  displayTimeMatch,
  emailAddress,
  findUnits,
  followedByMeridiem,
  eventsOn,
  findItem,
  formatClock,
  choicesOf,
  dayWith,
  moveText,
  formatWarning,
  type DayLine,
  type Proposed,
  formatClockText,
  formatItemPrice,
  formatMeters,
  formatPlan,
  formatRange,
  changesClock,
  entryTimes,
  formatDay,
  frameTrip,
  groupLog,
  itemHistory,
  itemRefs,
  letterParts,
  placeNow,
  planEnds,
  planOrder,
  zoneCity,
  zoneGap,
  zoneNote,
  layoutPage,
  tableCells,
  tableLook,
  termsLook,
  hasHandle,
  hoursOn,
  inlineRanges,
  isSameUrlText,
  itemCard,
  itemFacts,
  itemLead,
  itemPhotos,
  itemMark,
  itemIcon,
  itemTypes,
  itinerary,
  linkName,
  listStatus,
  listUnitKinds,
  spaceSlugs,
  located,
  logText,
  markdownParser,
  matchLeadingUnitEquivalent,
  metersBetween,
  messageLinkRanges,
  messageSnippet,
  movePlan,
  plainTextSummary,
  newItems,
  orderList,
  parseDoc,
  parseMessageLink,
  pickerEmoji,
  planFacts,
  priceChange,
  railRows,
  rowLabels,
  saidByTimes,
  rowOrders,
  shouldNotify,
  splitClockZone,
  standalonePage,
  tooltipCurrencies,
  tooltipDistances,
  tooltipPrices,
  tooltipTemperatures,
  tooltipTimes,
  stopsLeft,
  upNext,
  viewChart,
  viewItems,
  viewPoll,
  weekdayHours,
  weekdays,
  type Channel,
  type Bar,
  type Emoji,
  type Entry,
  type FrameAssets,
  type FrameState,
  type ListItem,
  type ListOrder,
  type LogEntry,
  type InlineRef,
  type Itinerary,
  type MarkdownToken,
  type MarkdownTokens,
  type Member,
  type Message,
  type Plan,
  type PlanPatch,
  type Part,
  type PartOf,
  type PlanTimes,
  type Point,
  type Polls,
  type PollTap,
  withPollTaps,
  type Preferences,
  type Rates,
  type Row,
  type RowOrder,
  type Trip,
  type UnitMatch,
  type ViewRow,
  tripLength,
} from "@repo/shared";
import {
  completedEmojiAt,
  customEmojiRanges,
  emojiRanges,
  emojiTrigger,
  replaceStandardEmoji,
  scanEmojiSegment,
  searchEmoji,
} from "@repo/shared/emoji";

type Token = MarkdownTokens.Generic;
type Context = {
  me: string;
  origin: string;
  slug: string;
  aliases?: string[];
  members: Member[];
  channels: Channel[];
  emoji: Emoji[];
  preferences: Preferences;
  rates: Rates | null;
  trip: Trip | null;
  polls: Polls;
  pages: { id: string; title: string }[];
  /** The time zone this phone is in. */
  ownZone: string;
};
type Style = { bold?: true; italic?: true; strike?: true; code?: true; href?: string; bare?: true };
type Inline = Style & {
  kind: "text" | "mention" | "channel" | "message" | "emoji" | "unit" | "image";
  text: string;
  id?: string;
  seq?: number;
  thread?: number;
  path?: string;
  rows?: { code: string; text: string }[];
  active?: string;
};
/** `rest` is what a cell says after its amount, such as "with insurance". */
type Cell = { value: Inline[]; rest?: Inline[]; long?: true };
type Named = { value: Inline[]; label: Inline[] };
type Block =
  | { kind: "paragraph"; inline: Inline[] }
  | { kind: "heading"; level: number; inline: Inline[] }
  | { kind: "code"; text: string; language?: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "callout"; tone: string; title: string; inline: Inline[]; blocks: Block[]; folds?: true; open?: true }
  | { kind: "numbers"; numbers: { value: Inline[]; label: Inline[] }[] }
  | { kind: "list"; start?: number; items: { checked?: boolean; blocks: Block[] }[] }
  /** `- **When:** a sunny weekday` on every line: names with their facts. */
  | { kind: "terms"; numbers: Named[]; need?: number }
  /** What a table is about, as the shared rules read it. The first row is its head. */
  | { kind: "bill" | "choices" | "records"; cells: Cell[][]; total?: number; shares?: (number | undefined)[]; pick?: number; verdict?: number; need?: number; each?: number; amounts?: number[]; grid?: true }
  | { kind: "rule" };

let context: Context & {
  /** The date where people are on the trip, or else here. */
  today: string;
  view?: Itinerary;
};

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®",
  trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", rarr: "→",
  larr: "←", times: "×", deg: "°", euro: "€", pound: "£" };
function decode(text: string) {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#(\d+)|#x([a-f0-9]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
    const code = decimal ? Number(decimal) : hex ? parseInt(hex, 16) : 0;
    if (code) return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    return entities[name] ?? whole;
  });
}

function unit(match: UnitMatch): Inline {
  const { rates, trip } = context;
  const { currency = "", distance = "", temperature = "", timeFormat = "" } = context.preferences;
  if (match.kind === "currency")
    return {
      kind: "unit", text: displayCurrencyMatch(match, currency, rates), id: match.kind, active: currency,
      rows: tooltipPrices(match, tooltipCurrencies(trip?.lists ?? [], rates, currency, match.currency), rates),
    };
  if (match.kind === "distance")
    return { kind: "unit", text: displayDistanceMatch(match, distance), id: match.kind, active: distance, rows: tooltipDistances(match) };
  if (match.kind === "temperature")
    return { kind: "unit", text: displayTemperatureMatch(match, temperature), id: match.kind, active: temperature, rows: tooltipTemperatures(match) };
  return { kind: "unit", text: displayTimeMatch(match, timeFormat), id: match.kind, active: timeFormat, rows: tooltipTimes(match) };
}

function withEmoji(items: Inline[]): Inline[] {
  return items.flatMap(item => {
    if (item.kind !== "text" || item.code || item.href || !item.text.includes(":")) return [item];
    const hits = scanEmojiSegment(item.text, context.emoji);
    if (!hits.length) return [item];
    const parts: Inline[] = [];
    let start = 0;
    for (const hit of hits) {
      if (hit.start > start) parts.push({ ...item, text: item.text.slice(start, hit.start) });
      if (hit.kind === "custom") {
        parts.push({ ...item, kind: "emoji", text: `:${hit.emoji.name}:`, id: hit.emoji.key });
      } else {
        parts.push({ ...item, text: hit.emoji });
      }
      start = hit.end;
    }
    if (start < item.text.length) parts.push({ ...item, text: item.text.slice(start) });
    return parts;
  });
}

function withUnits(items: Inline[]): Inline[] {
  const result: Inline[] = [];
  let skip = 0;
  items.forEach((item, i) => {
    const source = skip ? { ...item, text: item.text.slice(skip) } : item;
    skip = 0;
    if (!source.text) return;
    if (source.kind !== "text" || source.code || source.bare || !/\d/.test(source.text)) return void result.push(source);
    const matches = findUnits(source.text);
    const following = items.slice(i + 1).find(item => item.kind === "text" && /\S/.test(item.text))?.text;
    if (matches.length && followedByMeridiem(following, matches.at(-1)!, source.text.length)) matches.pop();
    if (!matches.length) return void result.push(source);
    // A bold or italic value can be followed by its equivalent in plain text, such as `**12 km** (7.5 mi)`.
    const last = matches.at(-1);
    const next = items[i + 1];
    if (last && !last.collapsed && last.end === source.text.length && (source.bold || source.italic) && next?.kind === "text")
      skip = matchLeadingUnitEquivalent(next.text, last);
    let start = 0;
    for (const match of matches) {
      if (match.start > start) result.push({ ...source, text: source.text.slice(start, match.start) });
      result.push({ ...source, ...unit(match) });
      start = match.end;
    }
    if (start < source.text.length) result.push({ ...source, text: source.text.slice(start) });
  });
  return result;
}

function refInline(ref: InlineRef, raw: string, style: Style): Inline {
  if (ref.kind === "mention") {
    const member = context.members.find(m => hasHandle(m, ref.handle));
    if (member) return { ...style, kind: "mention", text: member.name, id: member.id };
  } else {
    const channel = channelForPath(ref.channel, context.channels, context.members);
    if (channel) return { ...style, kind: "channel", text: channel.name, id: channel.id };
  }
  return { ...style, kind: "text", text: raw };
}

function plain(tokens: Token[] | undefined): string {
  return (tokens ?? []).map(t => ("tokens" in t && t.tokens ? plain(t.tokens) : "text" in t ? decode(String(t.text)) : "")).join("");
}

function flatten(tokens: Token[] | undefined, refs: Map<Token, InlineRef[]>, style: Style = {}): Inline[] {
  return (tokens ?? []).flatMap((raw): Inline[] => {
    const token = raw as MarkdownToken;
    switch (token.type) {
      case "strong":
        return flatten(token.tokens, refs, { ...style, bold: true });
      case "em":
        return flatten(token.tokens, refs, { ...style, italic: true });
      case "del":
        return flatten(token.tokens, refs, { ...style, strike: true });
      case "codespan":
        return [{ ...style, kind: "text", text: token.text, code: true }];
      case "br":
        return [{ ...style, kind: "text", text: "\n" }];
      case "image":
        return [{ ...style, kind: "image", text: decode(token.text), ...(/^https?:\/\//i.test(token.href) && { href: token.href }) }];
      case "link":
        return link(token, refs, style);
      case "text": {
        const found = refs.get(token);
        if (found) {
          const items: Inline[] = [];
          let from = 0;
          for (const ref of found) {
            if (ref.start > from) items.push({ ...style, kind: "text", text: decode(token.raw.slice(from, ref.start)) });
            items.push(refInline(ref, token.raw.slice(ref.start, ref.end), style));
            from = ref.end;
          }
          if (from < token.raw.length) items.push({ ...style, kind: "text", text: decode(token.raw.slice(from)) });
          return items;
        }
        if ("tokens" in token && token.tokens) return flatten(token.tokens, refs, style);
        return [{ ...style, kind: "text", text: decode(token.text) }];
      }
      default:
        return "text" in token ? [{ ...style, kind: "text", text: String(token.text) }] : [];
    }
  });
}

function link(token: MarkdownTokens.Link, refs: Map<Token, InlineRef[]>, style: Style): Inline[] {
  const { href } = token;
  const target = context.slug ? parseMessageLink(href, context.origin, spaceSlugs(context)) : null;
  if (target) {
    if (isSameUrlText(token.text, href))
      return [{ ...style, kind: "message", text: "Message", seq: target.seq, thread: target.thread, path: target.path }];
    return flatten(token.tokens, refs, { ...style, href: context.origin + target.path });
  }
  if (!/^(https?:\/\/|mailto:)/i.test(href) && !/^\?((page|list|item)=[a-f0-9]{16}|itinerary)$/.test(href)) return flatten(token.tokens, refs, style);
  const label = plain(token.tokens);
  return flatten(token.tokens, refs, { ...style, href, ...(isSameUrlText(label, href) && { bare: true as const }) });
}

function finish(tokens: Token[] | undefined, refs: Map<Token, InlineRef[]>) {
  return withUnits(withEmoji(flatten(tokens, refs)));
}

const calloutMark = /^\s*\[!(IMPORTANT|WARNING|CAUTION|TIP|NOTE)\]([-+])?[ \t]*/i;
/** `> [!NOTE]- Title` as something that stands out, and folds when it says so. */
function callout(blocks: Block[]): Block | undefined {
  const [first, ...rest] = blocks;
  if (first?.kind !== "paragraph" || first.inline[0]?.kind !== "text") return;
  const match = calloutMark.exec(first.inline[0].text);
  if (!match) return;
  const words = [{ ...first.inline[0], text: first.inline[0].text.slice(match[0].length) }, ...first.inline.slice(1)];
  // The rest of the first line is its title.
  const end = words.findIndex(item => item.text.includes("\n")), at = end < 0 ? 0 : words[end].text.indexOf("\n");
  const cut = (items: Inline[]) => items.filter(item => item.text);
  const title = end < 0 ? cut(words) : cut([...words.slice(0, end), { ...words[end], text: words[end].text.slice(0, at) }]);
  const body = end < 0 ? [] : cut([{ ...words[end], text: words[end].text.slice(at + 1) }, ...words.slice(end + 1)]);
  const heading = title.map(item => item.text).join("").trim();
  return {
    kind: "callout", tone: match[1].toLowerCase(), title: heading, inline: heading || !match[2] ? title : [{ kind: "text", text: "More" }],
    blocks: [...(body.length ? [{ kind: "paragraph" as const, inline: body }] : []), ...rest],
    ...(match[2] && { folds: true as const }), ...(match[2] === "+" && { open: true as const }),
  };
}
/** A table as what it is about: key numbers, a bill, a choice or records. */
function table(token: MarkdownTokens.Table, refs: Map<Token, InlineRef[]>): Block {
  const cells = tableCells(token), look = tableLook(cells), rows = [token.header, ...token.rows];
  if (look.kind === "facts") return { kind: "numbers", numbers: rows[1].map((cell, i) => ({ value: finish(cell.tokens, refs), label: finish(rows[0][i].tokens, refs) })) };
  if (look.kind === "terms") return { ...look, numbers: rows.slice(1).map(([name, words]) => ({ label: finish(name.tokens, refs), value: finish(words?.tokens, refs) })) };
  const long = look.kind === "records" ? look.long : [];
  return {
    ...look,
    cells: rows.map((row, r) => row.map((cell, column): Cell => {
      // The color of its name already says which one to take.
      const isPicked = look.kind === "records" && r > 0 && r - 1 === look.pick && column > 0;
      const items = flatten(cell.tokens, refs).map(item => (isPicked ? { ...item, bold: undefined } : item)), [first, ...others] = items, words = cells[r][column].text, at = r && column ? amountRest(words) : undefined;
      const isLong = long.includes(column) && { long: true as const };
      if (at === undefined || first?.kind !== "text" || first.bold || first.text.length < at) return { value: withUnits(withEmoji(items)), ...isLong };
      const rest = [{ ...first, text: first.text.slice(at).replace(/^,\s+/, "") }, ...others].filter(item => item.text);
      return { value: withUnits([{ ...first, text: first.text.slice(0, at) }]), rest: withUnits(withEmoji(rest)), ...isLong };
    })),
  };
}
/** Items that all start with a name in bold and a colon. */
function terms(items: Block[][]): Block | undefined {
  const found = items.map((blocks): Named | undefined => {
    const [first] = blocks;
    if (blocks.length !== 1 || first.kind !== "paragraph") return;
    const end = first.inline.findIndex(item => !item.bold), name = first.inline.slice(0, end), last = name.at(-1);
    if (!last?.text.endsWith(":")) return;
    const [next, ...rest] = first.inline.slice(end);
    const label = [...name.slice(0, -1), { ...last, text: last.text.slice(0, -1) }].filter(item => item.text).map(item => ({ ...item, bold: undefined }));
    return { label, value: [{ ...next, text: next.text.trimStart() }, ...rest] };
  });
  const said = (items: Inline[]) => items.map(item => item.text).join("");
  return items.length > 1 && found.every(one => !!one) ? { kind: "terms", numbers: found, ...termsLook(found.map(({ label, value }) => ({ name: said(label), words: said(value) }))) } : undefined;
}

function toBlocks(tokens: Token[], refs: Map<Token, InlineRef[]>): Block[] {
  return tokens.flatMap((raw): Block[] => {
    const token = raw as MarkdownToken;
    switch (token.type) {
      case "paragraph":
        return [{ kind: "paragraph", inline: finish(token.tokens, refs) }];
      case "text":
        return [{ kind: "paragraph", inline: finish([token], refs) }];
      case "heading":
        return [{ kind: "heading", level: token.depth, inline: finish(token.tokens, refs) }];
      case "code":
        return [{ kind: "code", text: token.text, ...(token.lang && { language: token.lang.split(/\s/)[0] }) }];
      case "blockquote": {
        const blocks = toBlocks(token.tokens, refs);
        return [callout(blocks) ?? { kind: "quote", blocks }];
      }
      case "list": {
        const items = token.items.map(item => ({
          ...(item.task && { checked: !!item.checked }),
          blocks: toBlocks(item.tokens.filter(t => t.type !== "checkbox"), refs),
        }));
        const named = token.ordered || token.items.some(item => item.task) ? undefined : terms(items.map(item => item.blocks));
        return [named ?? { kind: "list", ...(token.ordered && { start: Number(token.start) || 1 }), items }];
      }
      case "table":
        return [table(token, refs)];
      case "hr":
        return [{ kind: "rule" }];
      case "html":
        return token.text.trim() ? [{ kind: "paragraph", inline: [{ kind: "text", text: token.text.trim() }] }] : [];
      default:
        return [];
    }
  });
}

/** The web pages a message links to, in order, for link previews. */
function previews(blocks: Block[]) {
  const found = new Set<string>();
  const visit = (block: Block): void => {
    if (block.kind === "quote" || block.kind === "callout") block.blocks.forEach(visit);
    if (block.kind === "list") return block.items.forEach(item => item.blocks.forEach(visit));
    const items = "cells" in block ? block.cells.flat().flatMap(cell => [...cell.value, ...(cell.rest ?? [])]) : "numbers" in block ? block.numbers.flatMap(one => [...one.value, ...one.label]) : "inline" in block ? block.inline : [];
    for (const { kind, href } of items) {
      if (kind === "image" || !href || !/^https?:/i.test(href) || !URL.canParse(href)) continue;
      const url = new URL(href);
      url.hash = "";
      if (url.origin !== context.origin && !url.username && !url.password && found.size < 10) found.add(url.href);
    }
  };
  blocks.forEach(visit);
  return [...found];
}

/** The blocks of one piece of plain Markdown. */
function written(text: string, article: boolean) {
  const tokens = markdownParser.lexer(text, { ...markdownParser.defaults, breaks: !article });
  const refs = new Map<Token, InlineRef[]>();
  inlineRanges(text, { tokens, onText: (token, found) => void refs.set(token, found) });
  return toBlocks(tokens, refs);
}
/** Words someone wrote about an item, with its units but no other formatting. */
const phrase = (text: string) => withUnits([{ kind: "text", text }]);
/** Opens a place in Apple Maps, by where it is or else by what it is called. */
function placeUrl({ name, place, lat, lng, mapsUrl }: Pick<ListItem, "name" | "place" | "lat" | "lng" | "mapsUrl">) {
  if (lat !== undefined && lng !== undefined) return `https://maps.apple.com/place?coordinate=${lat},${lng}&name=${encodeURIComponent(name)}`;
  return place ? "https://maps.apple.com/search?query=" + encodeURIComponent(place) : mapsUrl;
}
/** Keeps a time range on one line, which would break after its dash. */
const whole = (range: string) => range.replaceAll("–", "–\u2060");
const memberName = (id: string) => context.members.find(member => member.id === id)?.name;
const money = () => ({ currency: context.preferences.currency, rates: context.rates, timeFormat: context.preferences.timeFormat });

const planned = (plan: Plan) => ({ plan: plan.id, text: whole(formatPlan(plan, context.preferences.timeFormat)), confirmed: !!plan.confirmed });
/** What someone proposes, in the words around it. */
const proposed = (change: Proposed) => {
  const { proposal: { id, by, plan, note, option }, kind, entry, from } = change, { timeFormat } = context.preferences;
  return {
    id, by, plan, note, option, kind, item: entry.item.id, name: entry.item.name, confirmed: !!from?.plan.confirmed,
    when: whole(kind === "move" ? moveText(change, true, timeFormat) : formatPlan(entry.plan, timeFormat)),
    ...(kind === "move" && { from: whole(moveText(change, false, timeFormat)) }),
  };
};
/** What a card, a row or a pin says about a place. Who voted comes from the item itself, so a tap shows at once. */
function present(row: ViewRow) {
  const { item, note, time } = row, photos = item ? itemPhotos(item) : [];
  const mark = item && !photos.length ? itemMark(item) : undefined, lead = item && itemLead(item, money(), memberName), map = item && placeUrl(item), card = item && itemCard(item, money(), memberName);
  // The column of times has room for the time alone, so its zone goes below it.
  const [from, until] = time?.split("–") ?? [], { at, zone } = splitClockZone(from);
  return {
    id: row.id, name: row.name, href: row.href, note: note ? phrase(note) : [], at, zone, until: until?.trim(), pin: row.pin, label: row.label,
    confirmed: !!row.confirmed, warnings: row.warnings.map(warning => formatWarning(warning, context.preferences)), gone: !!row.gone,
    ...(row.proposed && { proposed: proposed(row.proposed) }), ...(row.changes && { changes: row.changes.map(proposed) }),
    ...(item && {
      item: item.id, symbol: itemIcon(item).symbol, photos, mark, map, summary: note ? undefined : (item.summary ?? item.compactDescription),
      // What stands large in place of a picture isn't said again.
      lead: { ...lead, facts: lead?.facts.filter(fact => fact.text !== mark?.big) },
      card: { ...card, plan: card?.plan && planned(card.plan) },
      moved: moved(item),
      ...(item.href && { link: { href: item.href, name: linkName(item.href) } }),
      plans: (item.plans ?? []).map(planned),
      ...(row.pin && { lat: item.lat, lng: item.lng }),
    }),
  };
}
function itemsPart(part: PartOf<"items">) {
  const { trip, today, preferences } = context, groups = viewItems(part, trip ?? undefined, preferences), rows = groups.flatMap(group => group.rows);
  return {
    kind: part.view, map: !!part.map,
    groups: groups.map((group, i) => ({
      title: group.title, rows: group.rows.map(present), isToday: !!group.date && group.date === today,
      // Enough to choose a day by.
      short: group.title?.split(" · ")[0] || `${part.view === "days" ? "Day" : "Part"} ${i + 1}`,
    })),
    // Votes have a row of their own, and the picture says the rating.
    ...(part.view === "compare" && { comparison: compareItems(rows.map(row => row.item), part.show, money(), memberName).filter(fact => fact.key !== "votes" && fact.key !== "rating") }),
  };
}
function documentPart(part: Part, article: boolean) {
  const { trip, polls, me } = context;
  switch (part.kind) {
    case "text": return { kind: "text", blocks: written(part.text, article) };
    case "items": return itemsPart(part);
    case "photos": return { kind: "photos", photos: part.photos };
    case "poll": return { kind: "poll", poll: { id: part.id, ...viewPoll(part, polls, me) } };
    case "chart": return { kind: "chart", chart: viewChart(part, trip ?? undefined, money()) };
    // While a message is on its way, its HTML has no key yet.
    case "html": return { kind: "html", key: part.key, title: part.title, height: part.height };
  }
}
/** Whether a document shows more than words, so it has to be drawn again when a list or a poll changes. */
const isLive = (part: Part) => part.kind === "items" || part.kind === "chart" || part.kind === "poll";

/** A newer server may log something this app has no words for yet. */
const entryText = (entry: LogEntry) =>
  formatClockText(logText(entry, id => context.members.find(member => member.id === id)?.name ?? "someone") ?? "changed something", context.preferences.timeFormat);
const changes = (log: LogEntry[] = []) =>
  groupLog(log).map(({ by, at, entries }) => ({ id: entries.at(-1)!.n, by, at, lines: entries.map(entryText) }));

// What a stop on the itinerary says below its name: only the essential context for its type (Next Up keeps flight/train number too).
const stopFacts = ({ item }: Entry, detailed = false) => {
  const facts = planFacts(item, memberName).map(fact => fact.says);
  const place = item.place && (item.type !== "travel" || !facts.length) ? item.place : undefined;
  return [...facts, place, detailed ? item.details?.number : undefined].filter(Boolean)
    .map(fact => (String(fact).length < 22 ? String(fact).replaceAll(" ", "\u00a0") : fact)).join("\u00a0· ");
};
const moved = (item: ListItem) => priceChange(item, context.preferences.currency, context.rates);

const refsOf = (item: ListItem) => itemRefs(item, context.trip ?? undefined, context.pages, member => memberName(member) ?? "Someone");

const functions = {
  configure(next: Context) {
    const view = next.trip ? itinerary(next.trip) : undefined;
    context = { ...next, view, today: placeNow(view).date };
    return context.today;
  },
  /** The date and time where people are on the trip, or else here. */
  clock: () => placeNow(context.view),
  /** A message or page: its words, and each block with everything a view needs already decided. */
  document({ text, article }: { text: string; article: boolean }) {
    const { parts: all } = parseDoc(text), cover = article ? layoutPage(all).cover : undefined;
    const parts = all.map(part => documentPart(part, article)), words = parts[1];
    // The page's first words and its key numbers stand on its first picture. The parts keep their places, which `arrange` counts by.
    const onCover = cover?.lead && words?.kind === "text" && words.blocks ? words.blocks.splice(0, cover.facts ? 2 : 1) : [];
    return {
      parts: cover ? [{ kind: "cover", photos: cover.photos, blocks: onCover }, ...parts.slice(1)] : parts, isLive: all.some(isLive),
      links: article ? [] : previews(parts.flatMap(part => ("blocks" in part ? part.blocks ?? [] : []))),
    };
  },
  /** What is left of a long block after searching it, and in the order someone asked for. */
  arrange({ text, part: index, ...how }: { text: string; part: number; search: string; mine: boolean; order: RowOrder }) {
    const part = parseDoc(text).parts[index];
    if (part?.kind !== "items") return [];
    return arrangeRows(viewItems(part, context.trip ?? undefined), how, context.me, money()).map(({ title, rows }) => ({ title, rows: rows.map(row => row.id) }));
  },
  /** The polls with what this person just tapped, until the server has it. */
  polls: ({ polls, taps }: { polls?: Polls; taps: PollTap[] }) => withPollTaps(polls, taps, context.me),
  orders: () => Object.entries(rowOrders).map(([id, label]) => ({ id, label })),
  /** How far each of these is from someone. */
  distances: ({ from, to }: { from: Point; to: Point[] }) => to.map(point => formatMeters(metersBetween(from, point), context.preferences.distance)),
  /** Everything known about one item, so nobody has to look it up. */
  item({ id, plan }: { id: string; plan?: string }) {
    const { trip, today, preferences, rates, ownZone } = context;
    const { item, list } = findItem(trip ?? undefined, id) ?? {};
    if (!item) return null;
    const { total, perPerson } = formatItemPrice(item, preferences.currency, rates);
    const plans = context.view ? planOrder(context.view, item, today, plan) : [];
    const map = placeUrl(item), { priceFor, open } = item, hours = open || item.details?.hours;
    return {
      price: total ?? perPerson ?? (item.priceLevel ? "$".repeat(item.priceLevel) : undefined),
      priceNote: total ? (perPerson ? `${perPerson} each` : item.type === "stay" ? "total" : undefined) : perPerson ? "each" : undefined,
      pricedFor: priceFor && `Price for ${formatPlan({ date: priceFor.from, end: priceFor.to })}, ${priceFor.guests} ${priceFor.guests === 1 ? "guest" : "guests"}`,
      moved: moved(item),
      reviews: item.reviews?.toLocaleString("en-US"),
      // On the picture there is room for one price. The other follows below it.
      over: itemLead(item, money()).price, each: total && perPerson ? `${perPerson} each` : undefined,
      kind: item.details?.kind ?? itemTypes[item.type ?? defaultItemType]?.label ?? "",
      list: list?.name, map, photos: itemPhotos(item), symbol: itemIcon(item).symbol,
      today: hours ? `Today ${hoursOn(item, today, preferences.timeFormat) ?? "closed"}` : undefined,
      week: open ? weekdays.map(day => ({ day: day[0].toUpperCase() + day.slice(1), hours: weekdayHours(item, day, preferences.timeFormat) ?? "Closed" })) : [],
      note: item.note ? phrase(item.note) : [], summary: item.summary ?? (item.note ? undefined : item.compactDescription), quotes: item.quotes ?? [],
      facts: itemFacts(item, memberName, undefined, preferences.timeFormat).filter(([, value]) => value !== item.details?.kind).filter(([label]) => !(open && (label === "Open" || label === "Hours")))
        .filter(([label]) => !saidByTimes(plans, label))
        .map(([label, value]) => ({ label, value: phrase(value) })),
      plans: plans.map(entry => {
        const { plan, zone, endZone, warnings } = entry, crosses = changesClock(entry);
        return {
          plan: plan.id, text: whole(formatPlan(plan, preferences.timeFormat)), confirmed: !!plan.confirmed, ref: plan.ref,
          warnings: warnings.map(warning => formatWarning(warning, preferences)), unsure: warnings, zone, endZone,
          ends: planEnds(entry)?.map(end => ({ ...end, ...(end.time && { time: formatClock(end.time, preferences.timeFormat) }), date: formatDay(end.date) })) ?? [],
          day: formatDay(plan.date), time: whole(entryTimes(entry, crosses ? undefined : zone, preferences.timeFormat)),
          note: crosses || !(plan.time ?? item.details?.checkIn) ? undefined : zoneNote(zone, ownZone, plan.date),
          info: plan.info && written(plan.info, false),
        };
      }),
      proposals: (context.view?.proposed ?? []).filter(({ entry }) => entry.item.id === id).map(proposed),
      link: item.href ? { href: item.href, name: linkName(item.href) } : map ? { href: map, name: "Maps" } : undefined,
    };
  },
  /** What to keep for reading without a connection: the HTML and pictures of these documents. */
  needs({ texts }: { texts: string[] }) {
    const parts = texts.flatMap(text => parseDoc(text).parts);
    return {
      html: [...new Set(parts.flatMap(part => (part.kind === "html" && part.key ? [part.key] : [])))],
      photos: [...new Set(parts.flatMap(part => (part.kind === "photos" ? part.photos.map(photo => photo.src) : [])))],
    };
  },
  /** Every picture on the lists and the itinerary, covers first. */
  pictures() {
    const items = [...(context.trip?.lists.flatMap(list => list.items) ?? []), ...(context.trip?.unlisted ?? [])].map(itemPhotos);
    return [...new Set([...items.flatMap(photos => photos.slice(0, 1)), ...items.flat()])];
  },
  /** One line of text with its mentions, channels and message links, but no other formatting. `plain` drops Markdown's marks. */
  line({ text: written, plain }: { text: string; plain: boolean }) {
    const formatEmoji = (value: string) => replaceStandardEmoji(value, context.emoji);
    const text = plain ? plainTextSummary(written, 160, false, formatEmoji) : written;
    const found: { start: number; end: number; item: Inline }[] = inlineRanges(text).map(ref => ({
      start: ref.start, end: ref.end, item: refInline(ref, text.slice(ref.start, ref.end), {}),
    }));
    if (context.slug)
      for (const { start, end, link: target } of messageLinkRanges(text, context.origin, spaceSlugs(context)))
        found.push({ start, end, item: { kind: "message", text: "Message", seq: target.seq, thread: target.thread, path: target.path } });
    if (!plain && text.includes(":")) {
      for (const hit of emojiRanges(text, context.emoji)) {
        found.push({
          start: hit.start,
          end: hit.end,
          item: hit.kind === "custom" ? { kind: "emoji", text: `:${hit.emoji.name}:`, id: hit.emoji.key } : { kind: "text", text: hit.emoji },
        });
      }
    }
    found.sort((a, b) => a.start - b.start);
    const items: Inline[] = [];
    let from = 0;
    for (const { start, end, item } of found) {
      if (start < from) continue;
      if (start > from) items.push({ kind: "text", text: text.slice(from, start) });
      items.push(item);
      from = end;
    }
    if (from < text.length) items.push({ kind: "text", text: text.slice(from) });
    return items;
  },
  /** Where a draft mentions someone, a channel, or a custom emoji, to color it while typing. */
  references({ text }: { text: string }) {
    const refs = inlineRanges(text)
      .filter(ref => refInline(ref, "", {}).kind !== "text")
      .map(({ start, end }) => ({ start, end }));
    const custom = customEmojiRanges(text, context.emoji).map(({ start, end }) => ({ start, end }));
    return [...refs, ...custom];
  },
  snippet({ message, limit }: { message: Message; limit: number }) {
    return messageSnippet(message, limit, false, text => replaceStandardEmoji(text, context.emoji));
  },
  /** Everything the lists screen shows that needs a rule: order, status, prices, places and units. */
  lists() {
    const { trip, rates, preferences, me } = context;
    if (!trip) return null;
    return {
      units: listUnitKinds(trip.lists),
      currencies: currencyOptions(trip.lists, rates, preferences.currency),
      fresh: newItems(trip, me).map(({ item, list }) => ({ item: item.id, list: list.id })),
      changes: changes(trip.listLog),
      lists: trip.lists.map(list => ({
        id: list.id,
        symbol: itemIcon({ type: list.type }).symbol, status: listStatus(list),
        items: list.items.map(item => present({ id: item.id, item, name: item.name, note: item.note, warnings: [] })),
      })),
    };
  },
  /** The kinds of thing there are, in the order to offer them. */
  types: () => Object.entries(itemTypes).map(([id, { label, symbol, span }]) => ({ id, label, symbol, span, isDefault: id === defaultItemType })),
  /** The whole itinerary, worded and in order, so the app only lays it out. */
  itinerary() {
    const { trip, today, view, ownZone, preferences } = context;
    if (!trip || !view) return null;
    const { dates } = trip, now = view.days.find(day => day.date === today) ?? view.days[0];
    const about = ({ item, plan }: Entry) => ({
      item: item.id, plan: plan.id, name: item.name, symbol: itemIcon(item).symbol, confirmed: !!plan.confirmed,
    });
    const line = (row: Row, date: string, zone?: string, pin?: number, changed?: Proposed[]): object => {
      const { item, plan, continues } = row.entry, starts = !continues && (row.kind === "event" || row.kind === "arrive");
      const time = row.time && row.kind === "event" ? entryTimes(row.entry, zone, preferences.timeFormat) : formatClock(row.time, preferences.timeFormat), id = `${date}:${plan.id}:${row.kind}`;
      const shown = present({
        // The day itself already says that it is outside the travel dates.
        id, item, name: item.name, warnings: row.entry.warnings.filter(warning => warning !== "Outside the travel dates"), pin, time, label: rowLabels[row.kind],
        note: starts ? stopFacts(row.entry) : undefined, changes: changed, ...(starts && plan.confirmed && { confirmed: true }),
      });
      return {
        ...about(row.entry), id, label: rowLabels[row.kind], time, quiet: !starts, movable: starts, unsure: row.entry.warnings,
        shown: { ...shown, plans: undefined, ...(!starts && { symbol: undefined, mark: undefined }) },
        rivals: row.rivals.map(rival => line(rival, date, zone)),
      };
    };
    /** What someone proposes, on the day it would be. */
    const ghost = ({ ghost: change, group, choice }: Extract<DayLine, { ghost: unknown }>, outside: boolean) => {
      const { entry, kind, proposal: { id } } = change, { item, plan } = entry;
      return {
        ...about(entry), plan: "", id, label: "", time: formatClock(plan.time, preferences.timeFormat), quiet: false, movable: false, rivals: [], group, choice, unsure: [],
        shown: present({
          id, item, name: item.name, time: entryTimes(entry, undefined, preferences.timeFormat), proposed: change, note: kind === "add" ? stopFacts(entry) : undefined,
          warnings: entry.warnings.filter(warning => warning !== "Outside the travel dates" || !outside),
        }),
      };
    };
    const choices = choicesOf(view.proposed);
    // Each day has a map of its own, which counts from one. Ongoing located stays keep a pin on middle nights too.
    const dayLines = (rows: Row[], date: string, zone?: string, nights: Row[] = [], lines: DayLine[] = rows.map(row => ({ row, changes: [] })), outside = false) => {
      const pins = new Map<string, number>();
      const built = lines.map(one => {
        if ("ghost" in one) return ghost(one, outside);
        const { row, changes } = one, { item, continues } = row.entry;
        if (!continues && located(item) && !pins.has(item.id)) pins.set(item.id, pins.size + 1);
        return line(row, date, zone, continues ? undefined : pins.get(item.id), changes.length ? changes : undefined);
      });
      const stayPins = nights
        .filter(row => located(row.entry.item) && !pins.has(row.entry.item.id))
        .map(row => {
          const { item, plan } = row.entry;
          const pin = pins.size + 1;
          pins.set(item.id, pin);
          return present({ id: `${date}:${plan.id}:stay`, item, name: item.name, warnings: [], pin });
        });
      return { rows: built, stayPins };
    };
    const bar = (value: Bar) => ({ ...about(value.entry), kind: value.kind, label: value.label, from: value.from, to: value.to, others: value.rivals.length });
    return {
      ...(dates && {
        dates: { ...dates, title: formatRange(dates.start, dates.end), length: tripLength(dates, preferences.timeFormat) },
      }),
      total: view.total, confirmed: view.confirmed,
      // Every time is by the clock there, which only needs saying where it isn't this person's own.
      clock: zoneNote(now?.date === today ? now.zone : trip.zone ?? now?.zone, ownZone, now?.date ?? today),
      today: dayLines(eventsOn(view, today), today, now?.zone).rows,
      days: view.days.map((day, i) => {
        const known = railRows(view, day), planned = dayWith(view.proposed, day, known, choices);
        const { rows, stayPins } = dayLines(known, day.date, day.zone, day.rows.filter(row => row.kind === "night"), planned.lines, day.outside);
        return {
          zone: i && day.zone && zoneGap(view.days[i - 1].zone, day.zone, day.date) ? `${zoneCity(day.zone)} time` : undefined,
          date: day.date, ...dateParts(day.date), isToday: day.date === today, isPast: day.date < today, outside: day.outside,
          usedLanes: activeLanes(view.lanes, i), rows, stayPins, choices: planned.choices,
          groups: planned.groups.map(({ id, by, proposed: all }) => ({ id, by, proposals: all.map(({ proposal }) => proposal.id), names: all.map(({ entry }) => entry.item.name) })),
          isProposed: view.proposed.some(({ entry, kind }) => kind !== "remove" && entry.plan.date === day.date),
          marks: day.rows.filter(row => row.kind === "event").slice(0, 4).map(row => !!row.entry.plan.confirmed),
        };
      }),
      lanes: view.lanes.map(({ bars }) => ({ bars: bars.map(bar) })),
      waiting: view.waiting.map(({ item }) => present({ id: item.id, item, name: item.name, note: item.note, warnings: [] })),
      changes: changes(trip.log),
    };
  },
  /** What changes by the minute: what is next, and what is still to come today. */
  moment() {
    const { trip, preferences, view } = context, now = placeNow(view), today = now.date;
    if (!trip || !view) return null;
    const next = upNext(view, now), zone = next && view.days.find(day => day.date === next.date)?.zone;
    const id = (date: string, row: Row) => `${date}:${row.entry.plan.id}:${row.kind}`;
    return {
      // Everything from the next one on that has a time, for the Lock Screen.
      left: stopsLeft(view, now).map(({ date, row, starts, ends }) => {
        const { item, plan } = row.entry;
        return {
          id: id(date, row), name: item.name, symbol: itemIcon(item).symbol, starts, ends, zone: row.entry.zone,
          time: row.kind === "event" && !plan.end ? entryTimes(row.entry, undefined, preferences.timeFormat) : formatClock(row.time, preferences.timeFormat),
          about: [rowLabels[row.kind], item.place].filter(Boolean).join(" · "),
        };
      }),
      ...(next && { next: {
        // Last night's bar can still be going, which then stands with today.
        row: id(next.date, next.row), day: next.date < today ? today : next.date, soon: next.soon, plan: next.row.entry.plan.id, ref: next.row.entry.plan.ref, info: next.row.entry.plan.info && written(next.row.entry.plan.info, false),
        when: [rowLabels[next.row.kind], next.row.kind === "event" ? entryTimes(next.row.entry, zone, preferences.timeFormat) : formatClock(next.row.time, preferences.timeFormat)].filter(Boolean).join(" "),
        shown: present({ id: "next", item: next.row.entry.item, name: next.row.entry.item.name, warnings: next.row.entry.warnings, note: stopFacts(next.row.entry, true) }),
      } }),
    };
  },
  /** Where a plan ends up after an edit. With no plan, where a new one starts. */
  move: ({ plan, patch, type }: { plan?: PlanTimes; patch: PlanPatch; type?: string }) => movePlan(plan, patch, type),
  /** Who put an item here and what changed since, newest first. */
  history({ item: id }: { item: string }) {
    const { item } = findItem(context.trip ?? undefined, id) ?? {};
    return item
      ? itemHistory(item, context.trip ?? undefined, member => memberName(member) ?? "someone").map(entry => ({
          ...entry,
          text: formatClockText(entry.text, context.preferences.timeFormat),
        }))
      : [];
  },
  /** What people need at hand for an item: its booking email, tickets, pages and links. */
  refs({ item: id }: { item: string }) {
    const { item } = findItem(context.trip ?? undefined, id) ?? {};
    return item ? refsOf(item).map(({ body, ...ref }) => ({ ...ref, letter: ref.kind === "email" ? letterParts(body ?? "").map(part => ({ kind: "text", ...part })) : undefined })) : [];
  },
  /** What an agent's HTML draws live blocks from. The app adds the pictures. */
  frame({ space }: { space: string }): FrameState {
    const { me, members, trip, rates, preferences: { currency = "", distance = "", temperature = "", timeFormat = "" } } = context;
    return { user: me, space, members: members.map(member => ({ ...member, avatar: undefined })), currency, distance, temperature, timeFormat, rates, ...(trip && { trip: frameTrip(trip) }) };
  },
  /** A saved page or card as one document that needs no connection. */
  standalone: ({ copy, ...assets }: { copy: string } & FrameAssets) => standalonePage(copy, assets),
  order({ list: id, held }: { list: string; held?: ListOrder }) {
    const list = context.trip?.lists.find(l => l.id === id);
    return list ? orderList(list, context.me, held) : null;
  },
  notifies({ message, rootAuthor }: { message: Message; rootAuthor?: string }) {
    const member = context.members.find(m => m.id === context.me);
    return !!member &&
      shouldNotify(context.preferences, message, member, undefined, message.thread ? { rootAuthor } : undefined);
  },
  handle({ name }: { name: string }) {
    return availableHandle(name, handle => context.members.some(m => hasHandle(m, handle)));
  },
  checkHandle({ handle }: { handle: string }) {
    if (!agentHandle.test(handle)) return "invalid";
    return context.members.some(m => hasHandle(m, handle)) ? "taken" : "free";
  },
  agentPrompt: agentSetupPrompt,
  emoji: () => pickerEmoji,
  emojiTrigger: ({ text, cursor }: { text: string; cursor: number }) => emojiTrigger(text, cursor, context.emoji) ?? null,
  searchEmoji: ({ query, limit }: { query: string; limit: number }) => searchEmoji(query, context.emoji, limit),
  completedEmoji: ({ text, cursor }: { text: string; cursor: number }) => completedEmojiAt(text, cursor, context.emoji) ?? null,
  avatar(member: { name: string; handle: string }) {
    return avatarFallback(member);
  },
  email: ({ channel }: { channel: string }) => emailAddress(channel, context.slug),
};

Object.assign(globalThis, {
  speakeasy: (name: keyof typeof functions, input: string) =>
    JSON.stringify(functions[name](JSON.parse(input) as never) ?? null),
});
