export const voteLevels = ["must", "want", "willing", "no"] as const;
export type VoteLevel = (typeof voteLevels)[number];
export const itemStates = ["idea", "pick", "backup", "done"] as const;
export type ItemState = (typeof itemStates)[number];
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
  /** Label and value pairs for anything the standard fields don't cover. The label may be empty. */
  extras?: [label: string, value: string][];
  note?: string;
};
export type ListItem = ItemFields & {
  id: string;
  /** Workspace revision when the item was added. Orders items and drives the unread count. */
  n: number;
  key: string;
  name: string;
  state: ItemState;
  author: string;
  at: number;
  /** The page this item was first added from. */
  source?: string;
  votes: Record<string, VoteLevel>;
};
export type List = { id: string; name: string; kind: "one" | "several"; items: ListItem[] };
export type Trip = { lists: List[]; seen: number };
/** Units of each currency per one unit of `base`. */
export type Rates = { base: string; rates: Record<string, number>; at: number };

// One rule for the server, the app and the page components: the same key in a list is the same item.
export function itemKey(item: { key?: string; href?: string; name: string }) {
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
    .filter(({ item }) => item.n > trip.seen && item.author !== me)
    .sort((a, b) => b.item.n - a.item.n);
}

export function listStatus(list: List): { settled: boolean; text: string; picked?: string } {
  const chosen = list.items.filter(item => item.state === "pick" || item.state === "done");
  if (list.kind === "one" && chosen[0]) return { settled: true, picked: chosen[0].name, text: chosen[0].name };
  if (chosen.length) return { settled: true, text: `${chosen.length}/${list.items.length}` };
  return { settled: false, text: String(list.items.length) };
}

/** Returns the price in the viewer's currency, or as entered when it can't be converted. */
export function convert(amount: number, from: string | undefined, to: string | undefined, rates: Rates | null) {
  const source = rates?.rates[from ?? ""];
  const target = rates?.rates[to ?? ""];
  if (!from || !to || from === to || !source || !target) return { amount, currency: from };
  return { amount: (amount / source) * target, currency: to };
}

export function formatPrice(amount: number, currency?: string) {
  const whole = Math.abs(Math.round(amount * 100)) % 100 === 0;
  const digits = Math.abs(amount) >= 100 || whole ? 0 : 2;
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
