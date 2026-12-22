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
    about: "a restaurant, bar or market",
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
      number: { label: "Number", kind: "text" },
      duration: { label: "Takes", kind: "minutes" },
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

export type DetailKind = "text" | "number" | "minutes" | "time" | "days";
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
function formatDetail(kind: DetailKind, value: DetailValue) {
  if (kind === "days") return Array.isArray(value) ? formatDays(value) : "";
  if (kind === "minutes") return formatMinutes(Number(value));
  return String(value);
}

/** What an item's own type says about it, then anything else someone noted, as label and value. */
export function itemFacts(item: { type?: string; details?: ItemDetails; extras?: [label: string, value: string][] }) {
  const facts: [label: string, value: string][] = [];
  for (const [key, { label, kind }] of Object.entries(itemType(item.type).details)) {
    const value = item.details?.[key];
    if (value !== undefined) facts.push([label, formatDetail(kind, value)]);
  }
  return [...facts, ...(item.extras ?? [])];
}
