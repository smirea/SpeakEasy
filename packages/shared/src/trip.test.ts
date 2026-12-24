import { expect, test } from "bun:test";
import { orderList, type List, type ListItem } from "./trip.ts";

const item = (id: string, n: number, more: Partial<ListItem> = {}) => ({ id, n, name: id, state: "idea", votes: {}, author: "leo", ...more }) as ListItem;
const list = (...items: ListItem[]) => ({ id: "food", name: "Food", kind: "several", items }) as unknown as List;

test("a list opens with what still needs your vote first, and nothing in it moves after that, even when a vote keeps a suggestion", () => {
  const first = [item("mine", 1, { votes: { me: "must" } }), item("new", 2), item("theirs", 3, { votes: { leo: "want" } }), item("idea", 4, { suggested: true })];
  const found = orderList(list(...first), "me");
  expect(found).toEqual({ items: ["theirs", "new", "mine"], suggested: ["idea"] });
  const arrived = orderList(list(...first, item("added", 5), item("late", 6, { suggested: true })), "me", found);
  const voted = [
    item("mine", 1, { votes: { me: "no" } }), item("new", 2, { votes: { me: "must" }, state: "pick" }), item("theirs", 3, { votes: { leo: "no" } }),
    item("idea", 4, { votes: { me: "want" } }), item("added", 5, { state: "pick" }), item("late", 6, { votes: { me: "want" } }),
  ];
  expect(orderList(list(...voted), "me", arrived)).toEqual({ items: ["theirs", "new", "mine", "added"], suggested: ["idea", "late"] });
  // With the suggestions folded away, one that is kept would be out of sight there.
  expect(orderList(list(...voted), "me", { ...arrived, suggested: [] })).toEqual({ items: ["theirs", "new", "mine", "added", "idea", "late"], suggested: [] });
});
