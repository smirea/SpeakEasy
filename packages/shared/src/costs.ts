import { allItems } from "./itinerary.ts";
import { convert, type List, type ListItem, type Paid, type Trip } from "./trip.ts";
import type { Money } from "./views.ts";

export type Cost = { item: ListItem; list?: List; amount: number; paid?: Paid };
export type Costs = {
  currency?: string;
  total: number;
  /** What someone already paid. */
  paid: number;
  /** Biggest first. */
  lines: Cost[];
  /** Who pays whom to be even, in as few payments as this simple way finds. */
  owed: { from: string; to: string; amount: number }[];
  /** Prices without a currency or an exchange rate, which would add up wrong. */
  left: number;
};

/** Whether people are really going to pay for it, instead of still choosing. */
function counts({ item, list }: { item: ListItem; list?: List }) {
  if (item.suggested || (item.price === undefined && item.pricePerPerson === undefined)) return false;
  return !!item.paid || item.state === "pick" || !!item.plans?.some(plan => plan.confirmed) || (!!item.plans?.length && list?.kind !== "one");
}

/** Leaves someone out of what was paid, or in again. Someone always shares it, and it is for everyone until someone is left out. */
export function toggleShare({ by, for: some }: Paid, id: string, everyone: string[]): Paid {
  const sharing = some ?? everyone, next = sharing.includes(id) ? sharing.filter(other => other !== id) : [...sharing, id];
  if (!next.length) return { by, ...(some && { for: some }) };
  return { by, ...(!(next.length === everyone.length && everyone.every(person => next.includes(person))) && { for: next }) };
}

/** What the trip costs, who paid and who owes whom. `people` share whatever isn't for someone in particular. */
export function tripCosts(trip: Trip, people: string[], { currency, rates }: Money): Costs | undefined {
  const things = allItems(trip).filter(counts);
  if (!things.length || !people.length) return;
  const own = things.find(({ item }) => item.currency)?.item.currency, target = own && (currency || own);
  const lines: Cost[] = [], balance = new Map<string, number>();
  let left = 0;
  for (const { item, list } of things) {
    const sharing = item.paid?.for?.length ? item.paid.for : people;
    const shown = convert(item.price ?? item.pricePerPerson! * sharing.length, item.currency, target, rates);
    if (target && shown.currency !== target) {
      left++;
      continue;
    }
    lines.push({ item, ...(list && { list }), amount: shown.amount, ...(item.paid && { paid: item.paid }) });
    if (!item.paid) continue;
    const add = (id: string, amount: number) => balance.set(id, (balance.get(id) ?? 0) + amount);
    add(item.paid.by, shown.amount);
    for (const id of sharing) add(id, -shown.amount / sharing.length);
  }
  return {
    ...(target && { currency: target }), left, owed: settle(balance, target),
    lines: lines.sort((a, b) => b.amount - a.amount),
    total: lines.reduce((sum, line) => sum + line.amount, 0),
    paid: lines.reduce((sum, line) => sum + (line.paid ? line.amount : 0), 0),
  };
}

/** The one who owes most pays the one who is owed most, until everyone is even. */
function settle(balance: Map<string, number>, currency?: string) {
  // Nobody can pay less than the smallest coin.
  const coins = 10 ** (currency ? new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits! : 2);
  const owed: Costs["owed"] = [];
  const open = [...balance].map(([id, amount]) => ({ id, amount }));
  for (let i = 0; i < balance.size; i++) {
    open.sort((a, b) => a.amount - b.amount);
    const from = open[0], to = open.at(-1)!;
    const amount = Math.min(-from.amount, to.amount);
    if (amount * coins < 0.5) break;
    owed.push({ from: from.id, to: to.id, amount: Math.round(amount * coins) / coins });
    from.amount += amount;
    to.amount -= amount;
  }
  return owed;
}
