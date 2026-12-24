import { expect, test } from "bun:test";
import { orderListItems, type List, type ListItem } from "./trip.ts";

const item = (id: string, n: number, more: Partial<ListItem> = {}) => ({ id, n, name: id, state: "idea", votes: {}, author: "leo", ...more }) as ListItem;
const list = (...items: ListItem[]) => ({ id: "food", name: "Food", kind: "several", items }) as unknown as List;
const ids = ({ items, suggested }: ReturnType<typeof orderListItems>) => ({ items: items.map(({ id }) => id), suggested: suggested.map(({ id }) => id) });

test("a list opens with what still needs your vote first, and nothing in it moves after that, even when a vote keeps a suggestion", () => {
  const found = ids(orderListItems(list(item("mine", 1, { votes: { me: "must" } }), item("new", 2), item("theirs", 3, { votes: { leo: "want" } }), item("idea", 4, { suggested: true })), "me"));
  expect(found).toEqual({ items: ["theirs", "new", "mine"], suggested: ["idea"] });
  const after = list(
    item("mine", 1, { votes: { me: "no" } }), item("new", 2, { votes: { me: "must" }, state: "pick" }), item("theirs", 3, { votes: { leo: "no" } }),
    item("idea", 4, { votes: { me: "want" } }), item("added", 5),
  );
  expect(ids(orderListItems(after, "me", found))).toEqual({ items: ["theirs", "new", "mine", "added"], suggested: ["idea"] });
});
