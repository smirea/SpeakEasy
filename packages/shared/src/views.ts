import type { DocGroup, PartOf } from "./blocks.ts";
import { detailSpecs, formatDetail, formatMinutes, itemType } from "./itemTypes.ts";
import { closedOn, findItem, formatDay, formatTimes, isDate, itinerary, rowLabels } from "./itinerary.ts";
import {
  convert, formatItemPrice, formatPrice, rankListItems, savedItems, voteWeights, type List, type ListItem, type Rates, type Trip,
} from "./trip.ts";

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
  /** The number on its pin, when it has a position. */
  pin?: number;
  /** What it is on a day besides an event: checking in, staying or checking out. */
  label?: string;
  confirmed?: boolean;
  warnings: string[];
  /** The item was deleted since. */
  gone?: true;
};
export type ViewGroup = {
  title?: string;
  /** The day it stands for, which its title starts with. */
  date?: string;
  rows: ViewRow[];
};
export type Money = { currency?: string; rates: Rates | null };

const located = (item?: ListItem) => item?.lat !== undefined && item.lng !== undefined;

function dayGroups(trip: Trip, from?: string, to?: string): ViewGroup[] {
  const days = itinerary(trip).days.filter(day => (!from || day.date >= from) && (!to || day.date <= to));
  return days.map(day => ({
    date: day.date, title: [formatDay(day.date), ...new Set(day.cities.map(({ item }) => item.name))].join(" · "),
    rows: day.rows.map(({ entry, kind, time }) => ({
      id: `${day.date}:${entry.plan.id}:${kind}`, item: entry.item, list: entry.list, name: entry.item.name,
      time: kind === "event" ? formatTimes(entry.plan) : time, warnings: entry.warnings,
      ...(rowLabels[kind] && { label: rowLabels[kind] }), ...(entry.plan.confirmed && { confirmed: true }),
    })),
  }));
}
function writtenGroups(groups: DocGroup[], trip: Trip | undefined): ViewGroup[] {
  return groups.map(({ title, entries }, g) => {
    // A heading can name its day, such as `### 2027-01-03 Old town`, so each stop is checked against its hours.
    const [, date, rest] = /^(\d{4}-\d{2}-\d{2})\s*(?:[-–—:·]\s*)?(.*)$/.exec(title ?? "") ?? [];
    const day = date && isDate(date) ? date : undefined;
    return {
      ...(title && { title: day ? [formatDay(day), rest].filter(Boolean).join(" · ") : title }), ...(day && { date: day }),
      rows: entries.map((entry, i): ViewRow => {
        const { item, list } = (entry.item && findItem(trip, entry.item)) || {};
        const closed = item && day ? closedOn(item, day) : undefined;
        return {
          id: `${g}:${i}`, name: item?.name ?? entry.name, warnings: closed ? [closed] : [],
          ...(item && { item }), ...(list && { list }), ...(entry.item && !item && { gone: true as const }),
          ...(entry.href && { href: entry.href }), ...(entry.note && { note: entry.note }), ...(entry.time && { time: entry.time }),
        };
      }),
    };
  });
}

/** The rows of an items block, in the order to show them. */
export function viewItems(part: PartOf<"items">, trip: Trip | undefined): ViewGroup[] {
  let groups: ViewGroup[] = [];
  if (part.groups.some(group => group.entries.length)) groups = writtenGroups(part.groups, trip);
  else if (part.view === "days") groups = trip ? dayGroups(trip, part.from, part.to) : [];
  else {
    const list = trip?.lists.find(({ id }) => id === part.list);
    const kept = list && rankListItems({ ...list, items: savedItems(list) });
    if (kept) groups = [{ rows: kept.map(item => ({ id: item.id, item, list, name: item.name, warnings: [] })) }];
  }
  // The same place keeps its number when a day returns to it, such as the stay every morning.
  const pins = new Map<string, number>();
  for (const { rows } of groups) for (const row of rows) {
    if (!row.item || !located(row.item)) continue;
    if (!pins.has(row.item.id)) pins.set(row.item.id, pins.size + 1);
    row.pin = pins.get(row.item.id);
  }
  return groups;
}

export const rowOrders = { listed: "As listed", votes: "Most wanted", rating: "Best rated", price: "Cheapest" } as const;
export type RowOrder = keyof typeof rowOrders;
/** What is left of a long block after searching it, and in the order someone asked for. */
export function arrangeRows(groups: ViewGroup[], { search, mine, order }: { search: string; mine: boolean; order: RowOrder }, user: string, money: Money): ViewGroup[] {
  const wanted = search.trim().toLowerCase();
  const words = ({ name, note, item }: ViewRow) => [name, note, item?.summary, ...(item ? itemLead(item, money).facts : [])].join(" ").toLowerCase();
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

const count = (value: unknown, one: string) => (value === undefined ? undefined : `${value} ${one}${Number(value) === 1 ? "" : "s"}`);

/** What a card leads with: the price and rating people compare first, then what matters most for its type. */
export function itemLead(item: ListItem, { currency, rates }: Money, name?: (id: string) => string | undefined) {
  const { total, perPerson } = formatItemPrice(item, currency, rates);
  const details = item.details ?? {};
  const text = (key: string) => (details[key] === undefined ? undefined : formatDetail(detailSpecs[key].kind, details[key], name));
  const takes = details.duration === undefined ? undefined : formatMinutes(Number(details.duration));
  const facts: Record<string, (string | undefined)[]> = {
    stay: [count(details.bedrooms, "bedroom"), count(details.baths, "bath")],
    food: [text("cuisine")],
    activity: [takes],
    event: [[text("on"), text("starts")].filter(Boolean).join(" ") || undefined, text("venue")],
    place: [text("kind")],
    travel: [details.from && details.to ? `${details.from} → ${details.to}` : undefined, takes],
    task: [text("owner"), details.due === undefined ? undefined : `Due ${text("due")}`],
  };
  return {
    price: total ?? (perPerson ? `${perPerson} each` : item.priceLevel ? "$".repeat(item.priceLevel) : undefined),
    rating: item.rating === undefined ? undefined : String(item.rating),
    reviews: item.reviews === undefined ? undefined : compactCount(item.reviews),
    facts: [...(facts[item.type ?? ""] ?? []), item.type === "event" || item.type === "task" ? undefined : item.place]
      .filter((fact): fact is string => !!fact),
  };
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

function fact(item: ListItem | undefined, key: string, { currency, rates }: Money, name?: (id: string) => string | undefined): { text: string; value?: number } {
  if (!item) return { text: "" };
  switch (key) {
    case "price": case "pricePerPerson": {
      const amount = item[key];
      if (amount === undefined) return { text: "" };
      const shown = convert(amount, item.currency, currency, rates);
      // Prices compare in one currency, whichever ones they were written in.
      return { text: formatPrice(shown.amount, shown.currency), value: convert(amount, item.currency, rates?.base, rates).amount };
    }
    case "priceLevel": return { text: "$".repeat(item.priceLevel ?? 0), value: item.priceLevel };
    case "rating": return { text: item.rating === undefined ? "" : String(item.rating), value: item.rating };
    case "reviews": return { text: item.reviews === undefined ? "" : item.reviews.toLocaleString("en-US"), value: item.reviews };
    case "place": return { text: item.place ?? "" };
    case "votes": return { text: "", value: Object.keys(item.votes).length ? score(item) : undefined };
    default: {
      const value = item.details?.[key];
      if (value === undefined) return { text: item.extras?.find(([label]) => label.toLowerCase() === key.toLowerCase())?.[1] ?? "" };
      return { text: formatDetail(detailSpecs[key]?.kind ?? "text", value, name), ...(typeof value === "number" && { value }) };
    }
  }
}

export type Comparison = { key: string; label: string; cells: { text: string; best: boolean }[] }[];
/** The facts of several items side by side. Without `show`, every fact at least one of them has, the most telling first. */
export function compareItems(items: (ListItem | undefined)[], show: string[] | undefined, money: Money, name?: (id: string) => string | undefined): Comparison {
  const keys = show ?? ["price", "pricePerPerson", "rating", ...new Set(items.flatMap(item => Object.keys(itemType(item?.type).details))), "place", "priceLevel"];
  return keys.flatMap(key => {
    const cells = items.map(item => fact(item, key, money, name));
    if (key !== "votes" && !cells.some(cell => cell.text)) return [];
    const values = cells.flatMap(({ value }) => value ?? []), way = better[key];
    const top = way && values.length > 1 && new Set(values).size > 1 ? Math.max(...values.map(value => value * way)) * way : undefined;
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
    const code = money.currency || items.find(({ item }) => item?.currency)?.item?.currency;
    const isPrice = part.show === "price" || part.show === "pricePerPerson";
    // Bars drawn from prices share the currency their labels use.
    const values = items.map(({ item }, i) => {
      if (!isPrice || !item) return facts[i].value ?? null;
      const amount = item[part.show as "price" | "pricePerPerson"];
      return amount === undefined ? null : convert(amount, item.currency, code, money.rates).amount;
    });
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
  const low = shape === "bar" || bottom < (top - bottom) ? Math.min(0, bottom) : bottom, high = Math.max(top, low + (low ? 0 : 1));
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
  const { on, due, duration } = item.details ?? {};
  const date = item.type === "event" ? (on ?? item.plans?.[0]?.date) : item.type === "task" ? due : undefined;
  if (typeof date === "string" && isDate(date)) return { big: String(Number(date.slice(8))), small: formatDay(date).split(" ")[1] };
  if (item.type === "travel" && duration !== undefined) return { big: formatMinutes(Number(duration)) };
}
/** Every picture of an item, the cover first. */
export function itemPhotos(item: Pick<ListItem, "photo" | "photos">) {
  return [...new Set([item.photo, ...(item.photos ?? [])].filter((photo): photo is string => !!photo))];
}

export type Point = { lat: number; lng: number };
/** How to get from one stop to the next. `line` is an encoded polyline. */
export type Leg = { mode: "walk" | "drive"; minutes: number; meters: number; line?: string };
export function legText({ mode, minutes }: Leg) {
  return `${formatMinutes(Math.max(1, minutes))} ${mode}`;
}

/** How far apart two places are, as the crow flies. */
export function metersBetween(a: Point, b: Point) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
/** A distance in the unit someone chose. Without one it is metric. */
export function formatMeters(meters: number, unit?: string) {
  if (unit === "mi") {
    const miles = meters / 1609.344;
    return miles < 0.19 ? `${Math.round((meters * 3.28084) / 50) * 50} ft` : `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
  }
  return meters < 950 ? `${Math.max(1, Math.round(meters / 50)) * 50} m` : `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
}

/** The points of an encoded polyline. */
export function decodeLine(line: string): Point[] {
  const points: Point[] = [];
  let at = 0, lat = 0, lng = 0;
  const next = () => {
    let value = 0, shift = 0, byte: number;
    do {
      byte = line.charCodeAt(at++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32 && at < line.length);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (at < line.length) {
    lat += next();
    lng += next();
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}
