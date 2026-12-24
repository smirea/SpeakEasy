import { expect, test } from "bun:test";
import { orderList, type List, type ListItem } from "./trip.ts";

const item = (id: string, n: number, more: Partial<ListItem> = {}) => ({ id, n, name: id, state: "idea", votes: {}, author: "leo", ...more }) as ListItem;
const list = (...items: ListItem[]) => ({ id: "food", name: "Food", kind: "several", items }) as unknown as List;

test("a list opens with picked items first, then what still needs your vote, and nothing in it moves after that except trashing or restoring", () => {
  const first = [
    item("mine", 1, { votes: { me: "must" } }),
    item("new", 2),
    item("theirs", 3, { votes: { leo: "want" } }),
    item("winner", 4, { state: "pick" }),
    item("idea", 5, { suggested: true }),
  ];
  const found = orderList(list(...first), "me");
  expect(found).toEqual({ items: ["winner", "theirs", "new", "mine"], suggested: ["idea"], trashed: [] });
  const arrived = orderList(list(...first, item("added", 6), item("late", 7, { suggested: true })), "me", found);
  const voted = [
    item("mine", 1, { votes: { me: "no" } }), item("new", 2, { votes: { me: "must" }, state: "pick" }), item("theirs", 3, { votes: { leo: "no" } }),
    item("winner", 4, { state: "pick" }),
    item("idea", 5, { votes: { me: "want" } }), item("added", 6, { state: "pick" }), item("late", 7, { votes: { me: "want" } }),
  ];
  expect(orderList(list(...voted), "me", arrived)).toEqual({ items: ["winner", "theirs", "new", "mine", "added"], suggested: ["idea", "late"], trashed: [] });
  // With the suggestions folded away, one that is kept would be out of sight there.
  expect(orderList(list(...voted), "me", { ...arrived, suggested: [] })).toEqual({ items: ["winner", "theirs", "new", "mine", "added", "idea", "late"], suggested: [], trashed: [] });
  // Trashing moves an item out of the active list into the dumpster, and restoring returns it.
  const dumped = orderList(list(...voted.map(one => (one.id === "new" ? { ...one, trashed: true as const } : one))), "me", arrived);
  expect(dumped).toEqual({ items: ["winner", "theirs", "mine", "added"], suggested: ["idea", "late"], trashed: ["new"] });
  expect(orderList(list(...voted), "me", dumped)).toEqual({ items: ["winner", "theirs", "mine", "added", "new"], suggested: ["idea", "late"], trashed: [] });
});
