// The rules the web and the iOS app share, bundled into one script the app runs in JavaScriptCore. Everything crosses
// the boundary as JSON, and `Sources/Core/SharedScript.swift` declares the matching Swift types.
import "./url.ts";
import {
  agentHandle,
  agentSetupPrompt,
  availableHandle,
  avatarFallback,
  channelForPath,
  currencyOptions,
  dateParts,
  defaultItemType,
  displayCurrencyMatch,
  displayDistanceMatch,
  displayTemperatureMatch,
  emailAddress,
  findUnits,
  eventsOn,
  formatItemPrice,
  formatPlan,
  formatRange,
  formatTimes,
  frameTrip,
  groupLog,
  hasHandle,
  inlineRanges,
  isSameUrlText,
  itemFacts,
  itemMapUrl,
  itemType,
  itemTypes,
  itinerary,
  listStatus,
  listUnitKinds,
  logText,
  markdownParser,
  matchLeadingUnitEquivalent,
  messageLinkRanges,
  messageSnippet,
  movePlan,
  plainTextSummary,
  newItems,
  parseMessageLink,
  pickerEmoji,
  rowLabels,
  sectionListItems,
  shouldNotify,
  standalonePage,
  tooltipCurrencies,
  tooltipDistances,
  tooltipPrices,
  tooltipTemperatures,
  type Channel,
  type Bar,
  type Emoji,
  type Entry,
  type FrameAssets,
  type ListOrder,
  type LogEntry,
  type InlineRef,
  type MarkdownToken,
  type MarkdownTokens,
  type Member,
  type Message,
  type PlanPatch,
  type PlanTimes,
  type Preferences,
  type Rates,
  type Row,
  type Trip,
  type UnitMatch,
  tripLength,
} from "@repo/shared";

type Token = MarkdownTokens.Generic;
type Context = {
  me: string;
  origin: string;
  slug: string;
  members: Member[];
  channels: Channel[];
  emoji: Emoji[];
  preferences: Preferences;
  rates: Rates | null;
  trip: Trip | null;
  today: string;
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
type Block =
  | { kind: "paragraph"; inline: Inline[] }
  | { kind: "heading"; level: number; inline: Inline[] }
  | { kind: "code"; text: string; language?: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "list"; start?: number; items: { checked?: boolean; blocks: Block[] }[] }
  | { kind: "table"; align: (string | null)[]; rows: Inline[][][] }
  | { kind: "rule" };

let context: Context;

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
  const { currency = "", distance = "", temperature = "" } = context.preferences;
  if (match.kind === "currency")
    return {
      kind: "unit", text: displayCurrencyMatch(match, currency, rates), id: match.kind, active: currency,
      rows: tooltipPrices(match, tooltipCurrencies(trip?.lists ?? [], rates, currency, match.currency), rates),
    };
  if (match.kind === "distance")
    return { kind: "unit", text: displayDistanceMatch(match, distance), id: match.kind, active: distance, rows: tooltipDistances(match) };
  return { kind: "unit", text: displayTemperatureMatch(match, temperature), id: match.kind, active: temperature, rows: tooltipTemperatures(match) };
}

function withEmoji(items: Inline[]): Inline[] {
  if (!context.emoji.length) return items;
  return items.flatMap(item => {
    if (item.kind !== "text" || item.code || item.href || !item.text.includes(":")) return [item];
    const parts: Inline[] = [];
    let start = 0;
    for (const match of item.text.matchAll(/:([a-z0-9_+-]+):/giu)) {
      const icon = context.emoji.find(e => e.name === match[1].toLowerCase());
      if (!icon) continue;
      if (match.index > start) parts.push({ ...item, text: item.text.slice(start, match.index) });
      parts.push({ ...item, kind: "emoji", text: match[0], id: icon.key });
      start = match.index + match[0].length;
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
  const target = context.slug ? parseMessageLink(href, context.origin, context.slug) : null;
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
      case "blockquote":
        return [{ kind: "quote", blocks: toBlocks(token.tokens, refs) }];
      case "list":
        return [{
          kind: "list",
          ...(token.ordered && { start: Number(token.start) || 1 }),
          items: token.items.map(item => ({
            ...(item.task && { checked: !!item.checked }),
            blocks: toBlocks(item.tokens.filter(t => t.type !== "checkbox"), refs),
          })),
        }];
      case "table":
        return [{ kind: "table", align: token.align, rows: [token.header, ...token.rows].map(row => row.map(cell => finish(cell.tokens, refs))) }];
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
    if (block.kind === "quote") return block.blocks.forEach(visit);
    if (block.kind === "list") return block.items.forEach(item => item.blocks.forEach(visit));
    const items = block.kind === "table" ? block.rows.flat(2) : "inline" in block ? block.inline : [];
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

/** A newer server may log something this app has no words for yet. */
const entryText = (entry: LogEntry) =>
  logText(entry, id => context.members.find(member => member.id === id)?.name ?? "someone") ?? "changed something";
const changes = (log: LogEntry[] = []) =>
  groupLog(log).map(({ by, at, entries }) => ({ id: entries.at(-1)!.n, by, at, lines: entries.map(entryText) }));

const functions = {
  configure(next: Context) {
    context = next;
    return true;
  },
  markdown({ text, article }: { text: string; article: boolean }) {
    const tokens = markdownParser.lexer(text, { ...markdownParser.defaults, breaks: !article });
    const refs = new Map<Token, InlineRef[]>();
    inlineRanges(text, { tokens, onText: (token, found) => void refs.set(token, found) });
    const blocks = toBlocks(tokens, refs);
    return { blocks, links: article ? [] : previews(blocks) };
  },
  /** One line of text with its mentions, channels and message links, but no other formatting. `plain` drops Markdown's marks. */
  line({ text: written, plain }: { text: string; plain: boolean }) {
    const text = plain ? plainTextSummary(written, 160) : written;
    const found: { start: number; end: number; item: Inline }[] = inlineRanges(text).map(ref => ({
      start: ref.start, end: ref.end, item: refInline(ref, text.slice(ref.start, ref.end), {}),
    }));
    if (context.slug)
      for (const { start, end, link: target } of messageLinkRanges(text, context.origin, context.slug))
        found.push({ start, end, item: { kind: "message", text: "Message", seq: target.seq, thread: target.thread, path: target.path } });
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
  /** Where a draft mentions someone or a channel, to color it while typing. */
  references({ text }: { text: string }) {
    return inlineRanges(text).filter(ref => refInline(ref, "", {}).kind !== "text").map(({ start, end }) => ({ start, end }));
  },
  snippet({ message, limit }: { message: Message; limit: number }) {
    return messageSnippet(message, limit);
  },
  /** Everything the lists screen shows that needs a rule: order, status, prices, places and units. */
  lists() {
    const { trip, rates, preferences, me } = context;
    if (!trip) return null;
    const line = (text: string) => withUnits([{ kind: "text", text }]);
    return {
      units: listUnitKinds(trip.lists),
      currencies: currencyOptions(trip.lists, rates, preferences.currency),
      fresh: newItems(trip, me).map(({ item, list }) => ({ item: item.id, list: list.id })),
      changes: changes(trip.listLog),
      lists: trip.lists.map(list => ({
        id: list.id,
        status: listStatus(list),
        items: list.items.map(item => ({
          id: item.id,
          ...formatItemPrice(item, preferences.currency, rates),
          map: itemMapUrl(item),
          note: item.note ? line(item.note) : [],
          when: (item.plans ?? []).map(plan => ({ plan: plan.id, text: formatPlan(plan), confirmed: !!plan.confirmed })),
          // The photo and note already say what kind of place it is.
          facts: itemFacts(item).filter(([label]) => label.trim().toLowerCase() !== "type").map(([label, value]) => line(label ? `${label}: ${value}` : value)),
        })),
      })),
    };
  },
  /** The kinds of thing there are, in the order to offer them. */
  types: () => Object.entries(itemTypes).map(([id, { label, symbol, span }]) => ({ id, label, symbol, span, isDefault: id === defaultItemType })),
  /** The whole itinerary, worded and in order, so the app only lays it out. */
  itinerary() {
    const { trip, today } = context;
    if (!trip) return null;
    const view = itinerary(trip), { dates } = trip;
    const about = ({ item, plan }: Entry) => ({
      item: item.id, plan: plan.id, name: item.name, symbol: itemType(item.type).symbol, confirmed: !!plan.confirmed,
    });
    const present = (row: Row, date: string): object => ({
      ...about(row.entry), id: `${date}:${row.entry.plan.id}:${row.kind}`,
      label: rowLabels[row.kind], time: row.time && row.kind === "event" ? formatTimes(row.entry.plan) : (row.time ?? ""),
      quiet: row.kind === "night" || !!row.entry.continues, warnings: row.entry.warnings,
      movable: !row.entry.continues && (row.kind === "event" || row.kind === "arrive"),
      ...((row.kind === "event" || row.kind === "arrive") && !row.entry.continues
        ? { place: row.entry.item.place, map: itemMapUrl(row.entry.item), facts: itemFacts({ ...row.entry.item, extras: undefined }).map(fact => fact.join("\u00a0")) }
        : { facts: [] }),
      rivals: row.rivals.map(entry => present({ ...row, entry, rivals: [] }, date)),
    });
    const bar = (value: Bar) => ({ ...about(value.entry), from: value.from, to: value.to, others: value.rivals.length });
    return {
      ...(dates && {
        dates: { ...dates, title: formatRange(dates.start, dates.end), length: tripLength(dates) },
      }),
      total: view.total, confirmed: view.confirmed,
      today: eventsOn(view, today).map(row => present(row, today)),
      days: view.days.map(day => ({
        date: day.date, ...dateParts(day.date), isToday: day.date === today, isPast: day.date < today, outside: day.outside, noStay: day.noStay,
        cities: day.cities.map(about), rows: day.rows.map(row => present(row, day.date)),
        marks: day.rows.filter(row => row.kind === "event").slice(0, 4).map(row => !!row.entry.plan.confirmed),
      })),
      cities: view.cities.map(bar), stays: view.stays.map(bar),
      waiting: view.waiting.map(({ item, list }) => ({
        item: item.id, name: item.name, symbol: itemType(item.type).symbol, picked: item.state === "pick", list: list?.name ?? "",
      })),
      changes: changes(trip.log),
    };
  },
  /** Where a plan ends up after an edit. With no plan, where a new one starts. */
  move: ({ plan, patch, type }: { plan?: PlanTimes; patch: PlanPatch; type?: string }) => movePlan(plan, patch, type),
  /** The latest changes to one item, besides who added it. */
  history: ({ item }: { item: string }) =>
    [...(context.trip?.log ?? []), ...(context.trip?.listLog ?? [])]
      .filter(entry => entry.item === item && entry.action !== "add").sort((a, b) => b.at - a.at).slice(0, 4)
      .map(entry => ({ id: entry.n, by: entry.by, at: entry.at, lines: [entryText(entry)] })),
  /** What a card or page gets, already worded and without booking numbers. */
  frame: () => context.trip && frameTrip(context.trip),
  /** A saved page or card as one document that needs no connection. */
  standalone: ({ copy, ...assets }: { copy: string } & FrameAssets) => standalonePage(copy, assets),
  sections({ list: id, held }: { list: string; held?: ListOrder }) {
    const list = context.trip?.lists.find(l => l.id === id);
    if (!list) return null;
    const { needed, settled } = sectionListItems(list, context.me, held);
    return { needed: needed.map(item => item.id), settled: settled.map(item => item.id) };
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
  avatar(member: { name: string; handle: string }) {
    return avatarFallback(member);
  },
  email: ({ channel }: { channel: string }) => emailAddress(channel, context.slug),
};

Object.assign(globalThis, {
  speakeasy: (name: keyof typeof functions, input: string) =>
    JSON.stringify(functions[name](JSON.parse(input) as never) ?? null),
});
