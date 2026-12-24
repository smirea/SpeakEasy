import { expect, test } from "bun:test";
import { tripCosts } from "./costs.ts";
import type { ListItem, Trip } from "./trip.ts";

const people = ["ana", "bo", "cy"], money = { currency: "EUR", rates: { base: "EUR", rates: { EUR: 1, USD: 2 }, at: 0 } };
const item = (name: string, more: Partial<ListItem>): ListItem =>
  ({ id: name, n: 1, key: name, name, state: "idea", author: "ana", at: 0, votes: {}, currency: "EUR", ...more });
const costs = (items: ListItem[]) => tripCosts({ lists: [], seen: 0, unlisted: items } as Trip, people, money);

test("Whoever paid less than their share pays back whoever paid more, across currencies", () => {
  const value = costs([
    item("House", { price: 300, paid: { by: "ana" } }),
    item("Dinner", { price: 120, currency: "USD", paid: { by: "bo" } }),
  ])!;
  expect(value.owed).toEqual([{ from: "cy", to: "ana", amount: 120 }, { from: "bo", to: "ana", amount: 60 }]);
  expect([value.total, value.paid]).toEqual([360, 360]);
});

test("Something paid for a few is only shared by them, and a price per person counts each of them", () => {
  const value = costs([item("Class", { pricePerPerson: 40, paid: { by: "ana", for: ["ana", "bo"] } })])!;
  expect(value.total).toBe(80);
  expect(value.owed).toEqual([{ from: "bo", to: "ana", amount: 40 }]);
});

test("Only what people settled on costs anything, and a price without a currency or a rate is left out instead of added up wrong", () => {
  const value = costs([
    item("Idea", { price: 999 }), item("Suggested", { price: 999, suggested: true, state: "pick" }),
    item("Picked", { price: 50, state: "pick" }), item("Elsewhere", { price: 70, currency: "XYZ", state: "pick" }),
    item("Which money?", { price: 30, currency: undefined, state: "pick" }),
  ])!;
  expect([value.total, value.left]).toEqual([50, 2]);
});

test("What people owe is exact to the smallest coin of the currency", () => {
  const owed = (price: number, currency: string) => tripCosts({ lists: [], seen: 0, unlisted: [item("Tickets", { price, currency, paid: { by: "ana", for: ["ana", "bo"] } })] } as Trip, people, { currency, rates: null })!.owed.map(({ amount }) => amount);
  expect([owed(0.9, "EUR"), owed(201.5, "EUR"), owed(1001, "JPY")]).toEqual([[0.45], [100.75], [501]]);
});
