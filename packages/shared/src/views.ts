import type { DocGroup, PartOf } from "./blocks.ts";
import { allDetails, detailSpecs, formatDetail, formatMinutes, itemFacts, itemType } from "./itemTypes.ts";
import { dateParts, findItem, formatDay, formatWarning, isDate, itinerary, located, proposedTimes, rowLabels, rowTimes, shutAt, type Plan } from "./itinerary.ts";
import { dayWith, type Proposed } from "./proposals.ts";
import {
  convert, formatItemPrice, formatPrice, rankListItems, savedItems, voteLevels, voteWeights, type List, type ListItem, type Rates, type Trip,
} from "./trip.ts";
import { formatClock, formatClockText, splitClockZone, type DistanceUnit, type TimeFormat } from "./units.ts";

/** What a block shows, once its links are looked up in the trip. Every client lays this out in its own way. */
export type ViewRow = {
  /** Unique within its block. */
  id: string;
  item?: ListItem;
  list?: List;
  name: string;
  href?: string;
  note?: string;
  time?: string;
  /** How long it takes. */
  length?: string;
  /** Its place in the count on the map, when it has a position. `pinLabel` writes it. */
  pin?: number;
  /** The plan it stands for, where an item can have several. */
  plan?: Plan;
  /** What it is on a day besides an event: checking in, staying or checking out. */
  label?: string;
  confirmed?: boolean;
  warnings: string[];
  /** This is what someone proposes, not a plan. */
  proposed?: Proposed;
  /** What people propose to change about this plan. */
  changes?: Proposed[];
  /** The item was deleted since. */
  gone?: true;
};
export type ViewGroup = {
  title?: string;
  /** The day it stands for, which its title starts with. */
  date?: string;
  rows: ViewRow[];
};
export type Money = { currency?: string; rates: Rates | null; timeFormat?: TimeFormat | "" };

/** The clock and the distances of the person who looks. */
export type Units = { timeFormat?: TimeFormat | ""; distance?: DistanceUnit | "" };

function dayGroups(trip: Trip, units: Units, from?: string, to?: string): ViewGroup[] {
  const { timeFormat } = units, { days: all, proposed } = itinerary(trip);
  const days = all.filter(day => (!from || day.date >= from) && (!to || day.date <= to));
  return days.map(day => {
    const { lines } = dayWith(proposed, day, day.rows);
    return {
      date: day.date, title: [formatDay(day.date), [...new Set(day.cities.map(({ item }) => item.name))].join(" → ")].filter(Boolean).join(" · "),
      rows: lines.map((line): ViewRow => {
        const { entry, kind, time } = "row" in line ? line.row : { entry: line.ghost.entry, kind: "event" as const, time: line.ghost.entry.plan.time };
        return {
          id: "row" in line ? `${day.date}:${entry.plan.id}:${kind}` : line.ghost.proposal.id, item: entry.item, list: entry.list, name: entry.item.name, plan: entry.plan,
          ...("ghost" in line ? proposedTimes(entry, timeFormat) : rowTimes({ entry, kind, time }, timeFormat)),
          warnings: entry.warnings.map(warning => formatWarning(warning, units)),
          ...(rowLabels[kind] && { label: rowLabels[kind] }), ...(entry.plan.confirmed && { confirmed: true }),
          ...("ghost" in line ? { proposed: line.ghost } : line.changes.length && { changes: line.changes }),
        };
      }),
    };
  });
}
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
function writtenGroups(groups: DocGroup[], trip: Trip | undefined, timeFormat?: TimeFormat | ""): ViewGroup[] {
  return groups.map(({ title, entries }, g) => {
    // A heading can name its day, such as `### 2027-01-03 Old town`, so each stop is checked against its hours.
    const [, date, rest] = /^(\d{4}-\d{2}-\d{2})\s*(?:[-–—:·]\s*)?(.*)$/.exec(title ?? "") ?? [];
    const day = date && isDate(date) ? date : undefined;
    return {
      ...(title && { title: day ? [formatDay(day), rest].filter(Boolean).join(" · ") : title }), ...(day && { date: day }),
      rows: entries.map((entry, i): ViewRow => {
        const { item, list } = (entry.item && findItem(trip, entry.item)) || {};
        const [from, to] = (entry.time?.match(/\d{1,2}:\d{2}/g) ?? []).map(value => value.padStart(5, "0"));
        const range = /^\s*\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}\s*$/.test(entry.time ?? "");
        const { at } = splitClockZone(entry.time && formatClockText(range ? from : entry.time, timeFormat));
        const shut = day && item && shutAt(item, day, from, to);
        return {
          id: `${g}:${i}`, name: item?.name ?? entry.name, warnings: shut ? [formatClockText(shut, timeFormat)] : [],
          ...(item && { item }), ...(list && { list }), ...(entry.item && !item && { gone: true as const }),
          ...(entry.href && { href: entry.href }), ...(entry.note && { note: entry.note }),
          ...(at && { time: at }), ...(range && { length: formatMinutes((minutesOf(to) - minutesOf(from) + 1440) % 1440) }),
        };
      }),
    };
  });
}

/** The rows of an items block, in the order to show them. */
export function viewItems(part: PartOf<"items">, trip: Trip | undefined, units: Units = {}): ViewGroup[] {
  let groups: ViewGroup[] = [];
  if (part.groups.some(group => group.entries.length)) groups = writtenGroups(part.groups, trip, units.timeFormat);
  else if (part.view === "days") groups = trip ? dayGroups(trip, units, part.from, part.to) : [];
  else {
    const list = trip?.lists.find(({ id }) => id === part.list);
    const kept = list && rankListItems({ ...list, items: savedItems(list) });
    if (kept) groups = [{ rows: kept.map(item => ({ id: item.id, item, list, name: item.name, warnings: [] })) }];
  }
  numberPins(groups.map(({ rows }) => rows));
  return groups;
}
/** Counts the places of each group for the map. The same place keeps its number when a day returns to it, such as the stay
 *  every morning. Suggestions have a count of their own, so they never renumber the plan, and need none where the place has a pin already. */
export function numberPins(groups: Pick<ViewRow, "item" | "proposed" | "pin">[][]) {
  const plans = new Map<string, number>(), suggestions = new Map<string, number>();
  for (const rows of groups) {
    const known = new Set(rows.flatMap(({ item, proposed }) => (item && !proposed ? [item.id] : [])));
    for (const row of rows) {
      const { item, proposed } = row, count = proposed ? suggestions : plans;
      if (!item || !located(item) || (proposed && known.has(item.id))) continue;
      if (!count.has(item.id)) count.set(item.id, count.size + 1);
      row.pin = count.get(item.id);
    }
  }
}
/** Plans count 1, 2, 3 and suggestions A, B, C, then A1. */
export const pinLabel = ({ pin, proposed }: Pick<ViewRow, "pin" | "proposed">) =>
  !pin ? "" : proposed ? `${String.fromCharCode(65 + ((pin - 1) % 26))}${Math.floor((pin - 1) / 26) || ""}` : String(pin);

export const rowOrders = { listed: "As listed", votes: "Most wanted", rating: "Best rated", price: "Cheapest" } as const;
export type RowOrder = keyof typeof rowOrders;
/** What is left of a long block after searching it, and in the order someone asked for. */
export function arrangeRows(groups: ViewGroup[], { search, mine, order }: { search: string; mine: boolean; order: RowOrder }, user: string, money: Money): ViewGroup[] {
  const wanted = search.trim().toLowerCase();
  const words = ({ name, note, item }: ViewRow) => [name, note, item?.compactDescription, item?.summary, ...(item ? itemLead(item, money).facts.map(fact => fact.says) : [])].join(" ").toLowerCase();
  const keep = (row: ViewRow) => (!wanted || words(row).includes(wanted)) && (!mine || (!!row.item && !row.item.votes[user]));
  if (order === "listed") return groups.map(group => ({ ...group, rows: group.rows.filter(keep) })).filter(group => group.rows.length);
  const by = ({ item }: ViewRow) => {
    if (order === "votes") return item ? -score(item) : 0;
    if (order === "rating") return -(item?.rating ?? 0);
    const amount = item?.price ?? item?.pricePerPerson;
    return amount === undefined ? Infinity : convert(amount, item?.currency, money.rates?.base, money.rates).amount;
  };
  const rows = groups.flatMap(group => group.rows.filter(keep)).map(row => ({ row, rank: by(row) }));
  return rows.length ? [{ rows: rows.toSorted((a, b) => (a.rank === b.rank ? 0 : a.rank - b.rank)).map(({ row }) => row) }] : [];
}

/** A fact as short as it can be said. An icon stands for the words where everyone knows it. */
export type Fact = { text: string; icon?: FactIcon; says: string };
export type FactIcon = "bed" | "bath" | "person" | "clock";
const plain = (text: string | undefined): Fact[] => (text ? [{ text, says: text }] : []);
const count = (value: unknown, icon: FactIcon, one: string): Fact[] =>
  value === undefined ? [] : [{ icon, text: String(value), says: `${value} ${one}${Number(value) === 1 ? "" : "s"}` }];

/** The way Google writes it, so 4 reads as a rating and not as a count. */
export const formatRating = (rating: number) => (Number.isInteger(rating) ? rating.toFixed(1) : String(rating));

function leadDetails(item: ListItem, name?: (id: string) => string | undefined, timeFormat?: TimeFormat | "") {
  const details = item.details ?? {};
  const used = new Set<string>();
  const text = (key: string) => {
    if (details[key] === undefined) return undefined;
    used.add(key);
    return formatDetail(detailSpecs[key].kind, details[key], name, timeFormat);
  };
  const takeCount = (key: string, icon: FactIcon, one: string) => {
    if (details[key] === undefined) return [];
    used.add(key);
    return count(details[key], icon, one);
  };
  const takes = (): Fact[] => {
    if (details.duration === undefined) return [];
    used.add("duration");
    const length = formatMinutes(Number(details.duration));
    return [{ icon: "clock", text: length, says: length }];
  };
  let facts: Fact[] = [];
  switch (item.type) {
    case "stay": facts = [...takeCount("bedrooms", "bed", "bedroom"), ...takeCount("baths", "bath", "bath")]; break;
    case "food": facts = plain(text("cuisine")); break;
    case "activity": facts = takes(); break;
    case "event": facts = [...plain([text("on"), text("starts")].filter(Boolean).join(" ")), ...plain(text("venue"))]; break;
    case "place": facts = plain(text("kind")); break;
    case "travel": {
      const route = details.from && details.to ? (used.add("from"), used.add("to"), `${details.from} → ${details.to}`) : undefined;
      facts = [...plain(route), ...takes()];
      break;
    }
    case "task": facts = [...plain(text("owner")), ...plain(details.due === undefined ? undefined : `Due ${text("due")}`)]; break;
  }
  return { facts, used };
}

/** What a card leads with: the price and rating people compare first, then what matters most for its type. */
export function itemLead(item: ListItem, { currency, rates, timeFormat }: Money, name?: (id: string) => string | undefined) {
  const { total, perPerson } = formatItemPrice(item, currency, rates);
  return {
    price: total ?? (perPerson ? `${perPerson} each` : item.priceLevel ? "$".repeat(item.priceLevel) : undefined),
    rating: item.rating === undefined ? undefined : formatRating(item.rating),
    reviews: item.reviews === undefined ? undefined : compactCount(item.reviews),
    facts: [
      ...leadDetails(item, name, timeFormat).facts,
      ...(total && perPerson ? [{ icon: "person" as const, text: perPerson, says: `${perPerson} each` }] : []),
      ...(item.type === "event" || item.type === "task" ? [] : plain(item.place)),
    ],
  };
}
/** Every typed detail and extra not already shown by `itemLead`, preserving blank-label extras. */
export function itemRowFacts(item: ListItem, name?: (id: string) => string | undefined, timeFormat?: TimeFormat | "") {
  return itemFacts(item, name, leadDetails(item, name, timeFormat).used, timeFormat);
}
/** The single essential detail to show beside an item on an itinerary row: route for travel, venue/cuisine when there's no place, owner for tasks. */
export function planFacts(item: ListItem, name?: (id: string) => string | undefined): Fact[] {
  const details = item.details ?? {};
  switch (item.type) {
    case "travel":
      return details.from && details.to ? plain(`${details.from} → ${details.to}`) : [];
    case "food":
      return item.place ? [] : plain(details.cuisine === undefined ? undefined : String(details.cuisine));
    case "event":
      return details.venue && details.venue !== item.place ? plain(String(details.venue)) : [];
    case "task":
      return details.owner === undefined ? [] : plain(formatDetail("member", details.owner, name));
    default:
      return [];
  }
}

/**
 * What a card says before anyone asks for more, and what it says after. A plan and an event lead with their time, anything
 * else with its price. Without either, its first fact keeps the card from saying nothing but a name.
 */
export function itemCard(item: ListItem, money: Money, name?: (id: string) => string | undefined, own = item.plans?.[0]) {
  const { price, rating, reviews, facts: all } = itemLead(item, money, name), plan = item.type === "stay" ? undefined : own;
  const { on, starts } = item.details ?? {}, mark = item.photo ? undefined : itemMark(item);
  // Where a large date stands in for the photo, the price goes under the name.
  const when = plan ?? (item.type === "event" && !mark && typeof on === "string" && isDate(on) ? { date: on, time: starts } : undefined);
  const first = when ? `${dateParts(when.date).weekday} ${dateParts(when.date).day}${when.time ? `, ${formatClock(String(when.time), money.timeFormat)}` : ""}` : price;
  const facts = item.type === "event" && on && when ? all.slice(1) : all;
  // On photo cards keep secondary facts out of the primary line; only cards without a photo promote one when price & rating are absent.
  const spare = first || rating || item.photo ? undefined : facts.find(fact => !fact.icon && !(mark?.small && fact.text.includes(mark.big)));
  return {
    first: first ?? spare?.text, rating, reviews,
    // Its time already stands first. Being confirmed is news.
    plan: plan && !plan.confirmed ? undefined : own,
    facts: [...(when ? plain(price) : []), ...facts.filter(fact => fact !== spare)],
  };
}
/** Where the group's votes balance, from "No" at 0 to "Must" at 1. */
export function voteMean(votes: ListItem["votes"]) {
  const places = Object.values(votes).map(level => voteLevels.indexOf(level)).filter(place => place >= 0);
  return places.length ? places.reduce((sum, place) => sum + place, 0) / places.length / (voteLevels.length - 1) : undefined;
}
export function compactCount(value: number) {
  if (value < 1000) return String(value);
  return value < 10_000 ? `${(Math.floor(value / 100) / 10).toFixed(1).replace(/\.0$/, "")}k` : `${Math.floor(value / 1000)}k`;
}

/** Where more is better, or less. Anything else has no best. */
const better: Record<string, 1 | -1> = { price: -1, pricePerPerson: -1, rating: 1, bedrooms: 1, beds: 1, baths: 1, votes: 1 };
const factLabels: Record<string, string> = {
  price: "Total", pricePerPerson: "Per person", priceLevel: "Price", rating: "Rating", reviews: "Reviews", place: "Area", votes: "Votes",
};
const score = (item: ListItem) => Object.values(item.votes).reduce((sum, level) => sum + (voteWeights[level] ?? 0), 0);

function fact(item: ListItem | undefined, key: string, { currency, rates, timeFormat }: Money, name?: (id: string) => string | undefined): { text: string; value?: number; unit?: string } {
  if (!item) return { text: "" };
  switch (key) {
    case "price": case "pricePerPerson": {
      const amount = item[key];
      if (amount === undefined) return { text: "" };
      const shown = convert(amount, item.currency, currency, rates);
      // Prices compare in one currency, whichever ones they were written in.
      const common = convert(amount, item.currency, rates?.base, rates);
      return { text: formatPrice(shown.amount, shown.currency), value: common.amount, unit: common.currency };
    }
    case "priceLevel": return { text: "$".repeat(item.priceLevel ?? 0), value: item.priceLevel };
    case "rating": return { text: item.rating === undefined ? "" : formatRating(item.rating), value: item.rating };
    case "reviews": return { text: item.reviews === undefined ? "" : item.reviews.toLocaleString("en-US"), value: item.reviews };
    case "place": return { text: item.place ?? "" };
    case "votes": return { text: "", value: Object.keys(item.votes).length ? score(item) : undefined };
    default: {
      const value = allDetails(item)[key];
      if (value === undefined) return { text: item.extras?.find(([label]) => label.toLowerCase() === key.toLowerCase())?.[1] ?? "" };
      const formatted = formatDetail(detailSpecs[key]?.kind ?? "text", value, name, timeFormat);
      return { text: key === "hours" ? formatClockText(formatted, timeFormat) : formatted, ...(typeof value === "number" && { value }) };
    }
  }
}

export type Comparison = { key: string; label: string; cells: { text: string; best: boolean }[] }[];
/** The facts of several items side by side. Without `show`, every fact at least two of them have, the most telling first: one alone compares to nothing, unless it is a price. */
export function compareItems(items: (ListItem | undefined)[], show: string[] | undefined, money: Money, name?: (id: string) => string | undefined): Comparison {
  const keys = show ?? ["price", "pricePerPerson", "rating", ...new Set(items.flatMap(item => Object.keys(itemType(item?.type).details))), "place", "priceLevel"];
  return keys.flatMap(key => {
    const cells = items.map(item => fact(item, key, money, name));
    if (key !== "votes" && cells.filter(cell => cell.text).length < (show || key === "price" || items.length < 2 ? 1 : 2)) return [];
    const values = cells.flatMap(({ value }) => value ?? []), way = better[key];
    // Without exchange rates, prices in different currencies have no cheapest.
    const comparable = new Set(cells.flatMap(({ unit }) => unit ?? [])).size < 2;
    const top = way && comparable && values.length > 1 && new Set(values).size > 1 ? Math.max(...values.map(value => value * way)) * way : undefined;
    return [{ key, label: factLabels[key] ?? detailSpecs[key]?.label ?? key, cells: cells.map(({ text, value }) => ({ text, best: top !== undefined && value === top })) }];
  });
}

export type ChartView = {
  shape: "bar" | "line";
  labels: string[];
  series: { name: string; values: (number | null)[]; texts: string[] }[];
  /** Round numbers for its axis, from the lowest shown to the highest. */
  ticks: { value: number; text: string }[];
};
/** A chart's numbers with the words to show for them. */
export function viewChart(part: PartOf<"chart">, trip: Trip | undefined, money: Money): ChartView {
  let labels: string[], series: ChartView["series"], show: (value: number) => string;
  if ("show" in part) {
    const items = part.groups.flatMap(group => group.entries).map(entry => ({ entry, item: entry.item ? findItem(trip, entry.item)?.item : undefined }));
    const facts = items.map(({ item }) => fact(item, part.show, money));
    const isPrice = part.show === "price" || part.show === "pricePerPerson";
    const amounts = items.map(({ item }) => ({ amount: isPrice ? item?.[part.show as "price" | "pricePerPerson"] : undefined, currency: item?.currency }));
    // Bars share one axis: the reader's currency, or else the first one here. A price that can't be converted to it stays out.
    const written = amounts.find(({ amount, currency }) => amount !== undefined && currency)?.currency;
    const pricesIn = (to: string | undefined) => amounts.map(({ amount, currency }) => (amount === undefined ? undefined : convert(amount, currency, to, money.rates)));
    let code = money.currency || written, prices = pricesIn(code);
    if (!prices.some(price => price?.currency === code)) prices = pricesIn(code = written);
    const values = facts.map(({ value }, i) => (isPrice ? (prices[i]?.currency === code ? prices[i]?.amount : undefined) : value) ?? null);
    labels = items.map(({ entry, item }) => item?.name ?? entry.name);
    show = value => (isPrice ? formatPrice(value, code) : detailSpecs[part.show] ? formatDetail(detailSpecs[part.show].kind, value) : value.toLocaleString("en-US"));
    series = [{ name: factLabels[part.show] ?? detailSpecs[part.show]?.label ?? part.show, values, texts: values.map(value => (value === null ? "" : show(value))) }];
  } else {
    const { unit = "" } = part;
    const code = /^[A-Z]{3}$/.test(unit) ? unit : undefined;
    show = value => {
      if (!code) return `${value.toLocaleString("en-US")}${unit && (/^[%°]/.test(unit) ? unit : ` ${unit}`)}`;
      const shown = convert(value, code, money.currency, money.rates);
      return formatPrice(shown.amount, shown.currency);
    };
    labels = part.labels;
    series = part.series.map(one => ({ ...one, texts: one.values.map(value => (value === null ? "" : show(value))) }));
  }
  const values = series.flatMap(one => one.values.filter(value => value !== null));
  return { shape: part.shape, labels, series, ticks: ticks(values, part.shape).map(value => ({ value, text: show(value) })) };
}
function ticks(values: number[], shape: "bar" | "line") {
  if (!values.length) return [];
  const top = Math.max(...values), bottom = Math.min(...values);
  // Bars show size, so they start at zero. A line shows change, so it can start near its lowest point.
  const low = shape === "bar" || bottom < (top - bottom) ? Math.min(0, bottom) : bottom, high = Math.max(shape === "bar" ? 0 : top, top, low + (low ? 0 : 1));
  const rough = (high - low || Math.abs(high) || 1) / 3, scale = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find(size => size * scale >= rough)! * scale;
  const first = Math.floor(low / step) * step, all: number[] = [];
  for (let value = first; all.length < 8; value += step) {
    all.push(Number(value.toFixed(10)));
    if (value >= high) break;
  }
  return all;
}

/** Who chose what, by poll ID and then by the words of the choice. */
export type Polls = Record<string, Record<string, string[]>>;
export type PollView = { question: string; several: boolean; voters: number; choices: { text: string; members: string[]; mine: boolean; share: number; leads: boolean }[] };
/** After a JSON round trip even an empty tally inherits names like “constructor”. */
export function pollMembers(votes: Polls[string], choice: string) {
  return Object.hasOwn(votes, choice) ? votes[choice] : [];
}
/** A choice someone tapped, on or off. */
export type PollTap = { poll: string; choice: string; on: boolean; several: boolean };
/** What the server says, with this person's taps it hasn't answered yet on top. */
export function withPollTaps(polls: Polls | undefined, taps: PollTap[], me: string): Polls {
  const next: Polls = { ...polls };
  for (const { poll, choice, on, several } of taps) {
    const votes = next[poll] ?? {};
    next[poll] = Object.fromEntries(Object.entries({ ...votes, [choice]: pollMembers(votes, choice) }).map(([text, members]) => {
      if (text !== choice && (several || !on)) return [text, members];
      const others = members.filter(id => id !== me);
      return [text, text === choice && on ? [...others, me] : others];
    }));
  }
  return next;
}
export function viewPoll(part: PartOf<"poll">, polls: Polls | undefined, me: string): PollView {
  const votes = (part.id && polls?.[part.id]) || {};
  const tally = part.choices.map(text => pollMembers(votes, text));
  const voters = new Set(tally.flat()).size, most = Math.max(0, ...tally.map(members => members.length));
  return {
    question: part.question, several: part.several, voters,
    choices: part.choices.map((text, i) => ({
      text, members: tally[i], mine: tally[i].includes(me), share: voters ? tally[i].length / voters : 0, leads: most > 0 && tally[i].length === most,
    })),
  };
}

/** What to call the page an item links to. */
export function linkName(href: string) {
  const site = URL.canParse(href) ? new URL(href).hostname : "";
  return site.includes("airbnb.") ? "Airbnb" : site.includes("google.") || site.endsWith("goo.gl") ? "Google" : "Website";
}

/** Where to find a photo. Our own copies are `file:<key>`, and anyone holding the key can open one, like any page. */
export function photoUrl(photo: string, own: (key: string) => string, other: (url: string) => string) {
  return photo.startsWith("file:") ? own(photo.slice(5)) : other(photo);
}
/** Whether a message shows more than words, so it gets the whole width and a header of its own. */
export const hasBlock = (text: string) => /^:::\s*[a-z]/m.test(text);
/** What stands large where an item without a picture would show one: its day, how long it takes, or nothing. */
export function itemMark(item: ListItem): { big: string; small?: string } | undefined {
  // The yes and no stand there on a suggestion, so its date goes under the name.
  if (item.suggested) return;
  const { on, due, duration } = item.details ?? {};
  const date = item.type === "event" ? (on ?? item.plans?.[0]?.date) : item.type === "task" ? due : undefined;
  if (typeof date === "string" && isDate(date)) return { big: String(Number(date.slice(8))), small: formatDay(date).split(" ")[1] };
  if (item.type === "travel" && duration !== undefined) return { big: formatMinutes(Number(duration)) };
}
/** Every picture of an item, the cover first. */
export function itemPhotos(item: Pick<ListItem, "photo" | "photos">) {
  return [...new Set([item.photo, ...(item.photos ?? [])].filter((photo): photo is string => !!photo))];
}
