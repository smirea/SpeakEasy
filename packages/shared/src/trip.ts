export const voteLevels = ["must", "want", "willing", "no"] as const;
export type VoteLevel = (typeof voteLevels)[number];
export const itemStates = ["idea", "pick", "backup", "done"] as const;
export type ItemState = (typeof itemStates)[number];

export type ItemFields = {
  href?: string;
  photo?: string;
  rating?: number;
  reviews?: number;
  price?: number;
  currency?: string;
  place?: string;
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

export function newItems(trip: Trip, me: string) {
  return trip.lists
    .flatMap(list => list.items.map(item => ({ item, list })))
    .filter(({ item }) => item.n > trip.seen && item.author !== me)
    .sort((a, b) => b.item.n - a.item.n);
}

export function listStatus(list: List) {
  const chosen = list.items.filter(item => item.state === "pick" || item.state === "done");
  if (list.kind === "one" && chosen[0]) return { settled: true, text: chosen[0].name };
  if (chosen.length) return { settled: true, text: `${chosen.length} of ${list.items.length}` };
  const count = list.items.length;
  return { settled: false, text: count ? `${count} idea${count === 1 ? "" : "s"}` : "Empty" };
}

/** Returns the price in the viewer's currency, or as entered when it can't be converted. */
export function convert(amount: number, from: string | undefined, to: string | undefined, rates: Rates | null) {
  const source = rates?.rates[from ?? ""];
  const target = rates?.rates[to ?? ""];
  if (!from || !to || from === to || !source || !target) return { amount, currency: from };
  return { amount: (amount / source) * target, currency: to };
}

export function formatPrice(amount: number, currency?: string) {
  const digits = Math.abs(amount) >= 100 ? 0 : 2;
  if (!currency) return amount.toLocaleString(undefined, { maximumFractionDigits: digits });
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: digits }).format(amount);
  } catch {
    return `${amount.toLocaleString(undefined, { maximumFractionDigits: digits })} ${currency}`;
  }
}
