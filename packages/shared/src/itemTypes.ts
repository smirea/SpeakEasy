import { formatDay } from "./itinerary.ts";
import { formatClock, formatClockText, type TimeFormat } from "./units.ts";

/**
 * Every kind of thing a trip is made of. An entry here is all it takes to add one: the server validates its details,
 * agents get its schema and guidance, cards and pages take its details as attributes, and the web and iOS apps show
 * and edit it. `icon` needs a match in `apps/web/src/lib/ItemIcon.svelte`, which won't compile without it.
 */
export const itemTypes = {
  stay: {
    label: "Stay",
    symbol: "bed.double",
    /** Nights run from the first date to the morning of the last. A range covers both its dates. A day is one date. */
    span: "nights",
    about: "somewhere to sleep",
    details: {
      bedrooms: { label: "Bedrooms", kind: "number" },
      beds: { label: "Beds", kind: "number" },
      baths: { label: "Baths", kind: "number" },
      checkIn: { label: "Check-in", kind: "time" },
      checkOut: { label: "Check-out", kind: "time" },
    },
  },
  activity: {
    label: "Activity",
    symbol: "ticket",
    span: "day",
    about: "something to do or see",
    details: {
      days: { label: "Open", kind: "days" },
      hours: { label: "Hours", kind: "text" },
      duration: { label: "Takes", kind: "minutes" },
    },
  },
  food: {
    label: "Food",
    symbol: "fork.knife",
    span: "day",
    about: "somewhere to eat or drink",
    details: {
      cuisine: { label: "Cuisine", kind: "text" },
      days: { label: "Open", kind: "days" },
      hours: { label: "Hours", kind: "text" },
    },
  },
  travel: {
    label: "Travel",
    symbol: "airplane",
    span: "day",
    about: "a flight, train, drive or transfer",
    details: {
      from: { label: "From", kind: "text" },
      to: { label: "To", kind: "text" },
      by: { label: "By", kind: "text" },
      number: { label: "Number", kind: "text" },
      duration: { label: "Takes", kind: "minutes" },
    },
  },
  event: {
    label: "Event",
    symbol: "music.mic",
    span: "day",
    about: "something on at a set time, such as a show, a match or a festival",
    details: {
      on: { label: "On", kind: "date" },
      starts: { label: "Starts", kind: "time" },
      venue: { label: "Venue", kind: "text" },
      duration: { label: "Takes", kind: "minutes" },
    },
  },
  place: {
    label: "Place",
    symbol: "mappin.and.ellipse",
    span: "day",
    about: "somewhere to go that isn’t booked, such as a park, shop, market or neighborhood",
    details: {
      kind: { label: "Kind", kind: "text" },
      days: { label: "Open", kind: "days" },
      hours: { label: "Hours", kind: "text" },
    },
  },
  task: {
    label: "Task",
    symbol: "checkmark.circle",
    span: "day",
    about: "something someone has to do",
    details: {
      owner: { label: "Owner", kind: "member" },
      due: { label: "Due", kind: "date" },
    },
  },
  city: {
    label: "City",
    symbol: "building.2",
    span: "range",
    about: "a city, town or area to be based in",
    details: {},
  },
} as const satisfies Record<string, ItemTypeSpec>;

/** How a trip goes from one place to the next. Its icon says so before its name does. */
const travelModes = [
  ["train", "tram.fill", /\b(train|rail|railway|metro|subway|tram|shinkansen|express|eurostar|amtrak)\b/i],
  ["bus", "bus.fill", /\b(bus|coach|shuttle)\b/i],
  ["ferry", "ferry.fill", /\b(ferry|boat|ship|cruise)\b/i],
  ["car", "car.fill", /\b(car|drive|taxi|cab|uber|lyft|transfer|rental)\b/i],
  ["walk", "figure.walk", /\b(walk|hike|foot)\b/i],
] as const;
export type ItemIconName = ItemType | (typeof travelModes)[number][0];
/** The drawing for one item, by its web name and its SF Symbol. */
export function itemIcon(item: { type?: string; name?: string; details?: ItemDetails }): { icon: ItemIconName; symbol: string } {
  const type = ((item.type ?? "") in itemTypes ? item.type : defaultItemType) as ItemType;
  const by = item.details?.by === undefined ? item.name ?? "" : String(item.details.by);
  const mode = type === "travel" && travelModes.find(([, , words]) => words.test(by));
  return mode ? { icon: mode[0], symbol: mode[1] } : { icon: type, symbol: itemTypes[type].symbol };
}

export type DetailKind = "text" | "number" | "minutes" | "time" | "days" | "date" | "member";
export type DetailSpec = { label: string; kind: DetailKind };
type ItemTypeSpec = {
  label: string;
  symbol: string;
  span: "nights" | "range" | "day";
  about: string;
  details: Record<string, DetailSpec>;
};
export type ItemType = keyof typeof itemTypes;
export type DetailValue = string | number | string[];
export type ItemDetails = Record<string, DetailValue>;

export const itemTypeNames = Object.keys(itemTypes) as [ItemType, ...ItemType[]];
export const defaultItemType: ItemType = "activity";
/** An app loaded before a type existed still shows its items. */
export function itemType(type: string | undefined): ItemTypeSpec {
  return itemTypes[(type ?? "") as ItemType] ?? itemTypes[defaultItemType];
}
export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];
const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Every detail any type has, by key. A key means the same thing wherever it appears. */
export const detailSpecs: Record<string, DetailSpec> = Object.assign(
  {},
  ...Object.values(itemTypes).map(type => type.details),
);

function formatDays(value: string[]) {
  const open = weekdays.map(day => value.includes(day));
  if (open.every(Boolean)) return "Daily";
  const runs: string[] = [];
  for (let from = 0; from < 7; from++) {
    if (!open[from]) continue;
    let to = from;
    while (open[to + 1]) to++;
    runs.push(to - from > 1 ? `${weekdayNames[from]}–${weekdayNames[to]}` : weekdayNames.slice(from, to + 1).join(", "));
    from = to;
  }
  return runs.join(", ");
}
export function formatMinutes(total: number) {
  const hours = Math.floor(total / 60), minutes = Math.round(total % 60);
  return [hours && `${hours} h`, (minutes || !hours) && `${minutes} min`].filter(Boolean).join(" ");
}
/** A member shows as their name when `name` knows them. */
export function formatDetail(
  kind: DetailKind,
  value: DetailValue,
  name: (id: string) => string | undefined = () => undefined,
  timeFormat?: TimeFormat | "",
) {
  if (kind === "date") return formatDay(String(value));
  if (kind === "time") return formatClock(String(value), timeFormat);
  if (kind === "member") return name(String(value)) ?? String(value);
  if (kind === "days") return Array.isArray(value) ? formatDays(value) : "";
  if (kind === "minutes") return formatMinutes(Number(value));
  return String(value);
}

/** An item's details, with its listing's days and hours where nobody wrote others. */
export function allDetails({ type, details, open }: { type?: string; details?: ItemDetails; open?: Partial<Record<Weekday, string>> }): ItemDetails {
  if (!open || !("days" in itemType(type).details)) return details ?? {};
  const hours = [...new Set(Object.values(open))];
  return { days: Object.keys(open), ...(hours.length === 1 && { hours: hours[0] }), ...details };
}
/** What an item's own type says about it, then anything else someone noted, as label and value. */
export function itemFacts(
  item: { type?: string; details?: ItemDetails; open?: Partial<Record<Weekday, string>>; extras?: [label: string, value: string][] },
  name?: (id: string) => string | undefined,
  omit?: ReadonlySet<string>,
  timeFormat?: TimeFormat | "",
) {
  const facts: [label: string, value: string][] = [], details = allDetails(item);
  for (const [key, { label, kind }] of Object.entries(itemType(item.type).details)) {
    if (omit?.has(key)) continue;
    const value = details[key];
    // A temple is called one without saying that this is its kind.
    if (value !== undefined) {
      const formatted = formatDetail(kind, value, name, timeFormat);
      facts.push([key === "kind" || key === "cuisine" ? "" : label, key === "hours" ? formatClockText(formatted, timeFormat) : formatted]);
    }
  }
  return [...facts, ...(item.extras ?? [])];
}
