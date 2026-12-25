import type { ItemDetails, ItemType, Weekday } from "./itemTypes.ts";
import type { Message } from "./index.ts";
import type { LogEntry, Plan, TripDates } from "./itinerary.ts";
import type { Proposal } from "./proposals.ts";
import type { ItemRef } from "./refs.ts";

/** From least to most wanted, the order every vote line runs in. */
export const voteLevels = ["no", "willing", "interested", "want", "must"] as const;
export type VoteLevel = (typeof voteLevels)[number];
export const voteLabels: Record<VoteLevel, string> = {
  must: "Must",
  want: "Want",
  interested: "Interested",
  willing: "Willing",
  no: "No",
};
// Positive votes outweigh passive willingness; a veto cancels mild interest.
export const voteWeights: Record<VoteLevel, number> = {
  must: 4,
  want: 3,
  interested: 2,
  willing: 0.5,
  no: -2,
};
export const itemStates = ["idea", "pick", "backup"] as const;
export type ItemState = (typeof itemStates)[number];
export const listLayouts = ["cards", "rows"] as const;
export type ListLayout = (typeof listLayouts)[number];
export const defaultCurrencies = ["USD", "EUR", "MXN", "RON"] as const;

export type ItemFields = {
  href?: string;
  photo?: string;
  rating?: number;
  reviews?: number;
  /** Total price for the booking/group in `currency`. */
  price?: number;
  /** Per-person price in `currency`. */
  pricePerPerson?: number;
  currency?: string;
  /** Short neighborhood or location label shown on the map link. */
  place?: string;
  /** Direct Google Maps URL for the place. */
  mapsUrl?: string;
  lat?: number;
  lng?: number;
  /** What the item's type asks about, such as a stay's bedrooms. See `itemTypes`. */
  details?: ItemDetails;
  /** Label and value pairs for anything the standard fields don't cover. The label may be empty. */
  extras?: [label: string, value: string][];
  note?: string;
  /** More pictures, best first. `photo` is the cover. */
  photos?: string[];
  /** A very short one-line takeaway shown on cards at rest, morphing to the full description on hover/active. */
  compactDescription?: string;
  /** A sentence or two on what it is, from whoever lists it. */
  summary?: string;
  quotes?: Quoted[];
  /** 1 is cheap, 4 is very expensive. */
  priceLevel?: number;
  /** Opening hours by weekday. A day it leaves out is closed. */
  open?: Partial<Record<Weekday, string>>;
  /** What `price` was asked for, since a stay costs something else on other dates. */
  priceFor?: { from: string; to: string; guests: number };
  /** The listing its facts come from, such as `google:ChIJ…` or `airbnb:123`. */
  origin?: string;
  /** When those facts were last looked up. */
  checked?: number;
  /** What the listing asked for before its price changed, and when that was noticed. */
  was?: { price: number; currency?: string; at: number };
  /** Its booking email, tickets, pages and links, in the order people added them. */
  refs?: ItemRef[];
};
export type Quoted = { text: string; by?: string };
export type ListItem = ItemFields & {
  id: string;
  /** Workspace revision when the item was added. Orders items and drives the unread count. */
  n: number;
  key: string;
  name: string;
  /** Its own type, or its list's. Missing only from a server or cache older than types. */
  type?: ItemType;
  state: ItemState;
  done?: boolean;
  /** Found by an agent and only mentioned so far. A vote, a plan or saving it makes it a real item. */
  suggested?: true;
  /** Moved to the dumpster at the bottom of the list, out of active consideration without losing votes or details. */
  trashed?: true;
  author: string;
  at: number;
  /** The page this item was first added from. */
  source?: string;
  /** Fields manually edited by a human; agents need explicit override to change them. */
  manualFields?: string[];
  votes: Record<string, VoteLevel>;
  /** When it is on the itinerary. A city can be visited twice. */
  plans?: Plan[];
  /** Live messages linking here, excluding attachments. The sheet shows the most recent three. */
  discussion?: { count: number; recent: (Pick<Message, "seq" | "channel" | "thread" | "author" | "at"> & { snippet: string })[] };
  /** The time zone at its position, such as `America/Mexico_City`. Only on what is on the itinerary. */
  zone?: string;
};
export type List = { id: string; name: string; kind: "one" | "several"; trackDone?: boolean; type?: ItemType; layout?: ListLayout; items: ListItem[] };
export type Trip = {
  lists: List[];
  seen: number;
  /** Items that belong to the itinerary and no list, such as a flight. Trashed ones were deleted, and are here for the messages and pages that show them. */
  unlisted?: ListItem[];
  dates?: TripDates;
  /** Changes to the itinerary that wait for someone to accept them. */
  proposals?: Proposal[];
  /** The time zone most of its places are in. */
  zone?: string;
  /** The messages items point at, whole, so a booking can be read right there and without a connection. */
  messages?: Message[];
  /** The latest itinerary changes, newest first. */
  log?: LogEntry[];
  /** The latest changes to the lists themselves, newest first. */
  listLog?: LogEntry[];
};
/** Units of each currency per one unit of `base`. */
export type Rates = { base: string; rates: Record<string, number>; at: number };

export function isMapUrl(url: URL) {
  return /^(maps\.app\.goo\.gl|maps\.google\.[a-z.]+)$/.test(url.hostname) || (url.hostname === "goo.gl" && url.pathname.startsWith("/maps")) ||
    (/^(www\.)?google\.[a-z.]+$/.test(url.hostname) && url.pathname.startsWith("/maps"));
}
export function airbnbId(url: URL) {
  return /(^|\.)airbnb\.[a-z.]+$/.test(url.hostname) ? /^\/(?:rooms|h)\/(?:plus\/)?(\d+)/.exec(url.pathname)?.[1] : undefined;
}
/** The dates and people an Airbnb link was copied with. */
export function stayDates(url: URL | undefined) {
  const query = url?.searchParams, from = query?.get("check_in") ?? query?.get("checkin"), to = query?.get("check_out") ?? query?.get("checkout");
  if (!from || !to || !/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to) || from >= to) return;
  return { from, to, guests: Math.max(1, Number(query!.get("adults") ?? query!.get("guests")) || 1) };
}

export function airbnbQuote(href?: string) {
  if (!href || !URL.canParse(href)) return;
  const url = new URL(href), room = airbnbId(url);
  if (room) return { room, stay: stayDates(url) };
}

// One rule for the server, the app and the page components: the same key in a list is the same item.
export function itemKey(item: { key?: string; href?: string; name: string }) {
  const quote = !item.key && airbnbQuote(item.href);
  if (quote) {
    const { room, stay } = quote;
    return `airbnb:${room}` + (stay ? `:${stay.from}:${stay.to}:${stay.guests}` : "");
  }
  return (item.key || item.href || item.name).trim().toLowerCase().slice(0, 400);
}

/** Reorders lists to match `order`, ignoring unknown IDs and keeping unlisted lists in their current order at the end. */
export function orderLists<T extends { id: string }>(lists: readonly T[], order: readonly string[]): T[] {
  const byId = new Map(lists.map(list => [list.id, list]));
  const seen = new Set<string>();
  const result: T[] = [];
  for (const id of order) {
    const list = byId.get(id);
    if (list && !seen.has(id)) {
      seen.add(id);
      result.push(list);
    }
  }
  for (const list of lists) {
    if (!seen.has(list.id)) result.push(list);
  }
  return result;
}

export function newItems(trip: Trip, me: string) {
  return trip.lists
    .flatMap(list => list.items.map(item => ({ item, list })))
    .filter(({ item }) => item.n > trip.seen && item.author !== me && !item.suggested && !item.trashed)
    .sort((a, b) => b.item.n - a.item.n);
}

/** What people are choosing between, without what an agent only mentioned or what was moved to the dumpster. */
export function savedItems(list: List) {
  return list.items.filter(item => !item.suggested && !item.trashed);
}

export function listStatus(list: List): { settled: boolean; text: string; picked?: string } {
  if (list.kind === "one") {
    const picked = list.items.find(item => item.state === "pick" && !item.trashed);
    if (picked) return { settled: true, picked: picked.name, text: picked.name };
    return { settled: false, text: String(savedItems(list).length) };
  }
  const items = savedItems(list);
  const chosen = items.filter(item => item.state === "pick" || (list.trackDone && item.done));
  if (chosen.length) return { settled: true, text: `${chosen.length}/${items.length}` };
  return { settled: false, text: String(items.length) };
}

export const voteScore = (item: ListItem) =>
  Object.values(item.votes).reduce((sum, level) => sum + (voteWeights[level] ?? 0), 0);

/** Orders list items with winners first, then by net vote weight, then creation order. */
export function rankListItems(list: List): ListItem[] {
  const group = (item: ListItem) => {
    const done = Boolean(list.trackDone && item.done);
    if (list.kind === "one") {
      if (item.state === "pick") return 0;
      if (item.state === "backup") return 1;
      return done ? 3 : 2;
    }
    if (done) return 3;
    return item.state === "pick" ? 0 : 2;
  };
  return list.items.toSorted((a, b) => group(a) - group(b) || voteScore(b) - voteScore(a) || a.n - b.n);
}

/** The items of a list from top to bottom, by ID. */
export type ListOrder = { items: string[]; suggested: string[]; trashed: string[] };

/** The order someone found things in, with what is new since then at the end. Hold on to the result, and nothing moves. */
export const holdOrder = (held: string[], now: string[]) => [...held, ...now.filter(id => !held.includes(id))];

/**
 * Sorts a list for someone opening it: picked items first, then what still waits for their vote (led by what others already
 * voted on), then the rest. What agents only suggested stands apart, and trashed items live in the dumpster at the bottom.
 * With the order returned last time nothing moves on votes, not even a suggestion that a vote keeps—while explicit actions
 * (picking an item, trashing it to the dumpster, or restoring it) move it immediately to its section. Hold no suggestions
 * while they are folded away: one that is kept then joins the list, where people see it. What is new follows at the end,
 * and an ID whose item is gone keeps its place in case it comes back.
 */
export function orderList(list: List, user: string, held?: Partial<ListOrder>): ListOrder {
  // Nobody votes on a task. It waits until it is done.
  const waits = (item: ListItem) => item.type === "task" ? !item.done : !item.votes[user] && item.state !== "pick" && !(list.trackDone && item.done);
  const place = (item: ListItem) => (item.state === "pick" ? 0 : !waits(item) ? 3 : Object.keys(item.votes).length ? 1 : 2);
  const trashedIds = new Set(list.items.filter(item => item.trashed).map(item => item.id));
  const pickedIds = new Set(list.items.filter(item => item.state === "pick" && !item.trashed).map(item => item.id));
  const heldAll = [...(held?.items ?? []), ...(held?.suggested ?? [])];
  const heldPicks = heldAll.filter(id => pickedIds.has(id));
  const heldItems = (held?.items ?? []).filter(id => !trashedIds.has(id) && !pickedIds.has(id));
  const heldSuggested = (held?.suggested ?? []).filter(id => !trashedIds.has(id) && !pickedIds.has(id));
  const heldTrashed = (held?.trashed ?? []).filter(id => trashedIds.has(id));
  const placed = new Set([...heldPicks, ...heldItems, ...heldSuggested, ...heldTrashed]);
  const ranked = rankListItems(list);
  const added = ranked.filter(item => !placed.has(item.id));
  const ids = (items: ListItem[]) => items.map(item => item.id);
  const newPicks = ids(added.filter(item => item.state === "pick" && !item.trashed));
  const newItems = ids(added.filter(item => !item.suggested && !item.trashed && item.state !== "pick").toSorted((a, b) => place(a) - place(b)));
  return {
    items: [...heldPicks, ...newPicks, ...holdOrder(heldItems, newItems)],
    suggested: holdOrder(heldSuggested, ids(added.filter(item => item.suggested && !item.trashed))),
    trashed: holdOrder(heldTrashed, ids(added.filter(item => item.trashed))),
  };
}

/** Returns the price in the viewer's currency, or as entered when it can't be converted. */
export function convert(amount: number, from: string | undefined, to: string | undefined, rates: Rates | null) {
  const source = rates?.rates[from ?? ""];
  const target = rates?.rates[to ?? ""];
  if (!from || !to || from === to || !source || !target) return { amount, currency: from };
  return { amount: (amount / source) * target, currency: to };
}

/** Cents are left out of bigger amounts, unless someone has to pay exactly that. */
export function formatPrice(amount: number, currency?: string, exact = false) {
  const whole = Math.abs(Math.round(amount * 100)) % 100 === 0;
  const digits = (Math.abs(amount) >= 100 && !exact) || whole ? 0 : 2;
  // Fixed en-US locale keeps dollar-family symbols unambiguous ($, MX$, CA$, A$) across viewer locales.
  if (!currency) return amount.toLocaleString("en-US", { maximumFractionDigits: digits });
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount.toLocaleString("en-US", { maximumFractionDigits: digits })} ${currency}`;
  }
}

export function hasPrices(lists: readonly List[]) {
  return lists.some(list => list.items.some(item => item.price !== undefined || item.pricePerPerson !== undefined));
}

/** Currencies shown in the quick selector: the 4 defaults plus any currency used by list items or already chosen. */
export function currencyOptions(
  lists: readonly List[],
  rates: Rates | null,
  current?: string,
  preferred: readonly string[] = defaultCurrencies,
) {
  const table = rates?.rates;
  if (!table) return [];
  const seen = new Set<string>();
  const add = (code?: string) => {
    const clean = code?.trim().toUpperCase();
    if (clean && table[clean] && !seen.has(clean)) seen.add(clean);
  };
  for (const code of preferred) add(code);
  for (const list of lists) {
    for (const item of list.items) add(item.currency);
  }
  add(current);
  return [...seen];
}

export function itemMapUrl(item: Pick<ItemFields, "mapsUrl" | "lat" | "lng" | "place">) {
  if (item.mapsUrl) return item.mapsUrl;
  const query = item.lat !== undefined && item.lng !== undefined ? `${item.lat},${item.lng}` : item.place;
  return query ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query) : undefined;
}

export function formatItemPrice(
  item: Pick<ItemFields, "price" | "pricePerPerson" | "currency">,
  to: string | undefined,
  rates: Rates | null,
) {
  const format = (value: number | undefined) => {
    if (value === undefined) return undefined;
    const shown = convert(value, item.currency, to, rates);
    return formatPrice(shown.amount, shown.currency);
  };
  return { total: format(item.price), perPerson: format(item.pricePerPerson) };
}
/** How a listing's price moved since people last saw it, or nothing after a while. */
export function priceChange({ was, price, currency }: Pick<ItemFields, "was" | "price" | "currency">, to: string | undefined, rates: Rates | null, now = Date.now()) {
  if (!was || price === undefined || was.currency !== currency || now - was.at > 14 * 86_400_000) return;
  const by = convert(Math.abs(price - was.price), currency, to, rates);
  return { up: price > was.price, text: `${price > was.price ? "Up" : "Down"} ${formatPrice(by.amount, by.currency)}`, at: was.at };
}
