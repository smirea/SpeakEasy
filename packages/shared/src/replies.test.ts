import { expect, test } from "bun:test";
import { replyTree } from "./replies.ts";

test("A reply can be followed through siblings, missing parents and unsent descendants", () => {
  const row = (seq: number, parent: number, deleted = false) => ({ seq, quote: { seq: parent, deleted: false }, deleted });
  const { threads, replies } = replyTree([
    row(16, 3), row(17, 16), row(18, 5), row(19, 3), row(20, 17, true), row(-1, 17),
  ]);
  expect(threads.get(-1)).toEqual(new Set([3, 16, 17, 19, -1]));
  expect(threads.get(19)).toBe(threads.get(-1));
  expect(threads.get(18)).toEqual(new Set([5, 18]));
  expect(replies.has(20)).toBe(false);
  expect(replies.get(17)).toBe(16);
});

test("Deleting a parent removes its reply links while keeping the remaining conversation connected", () => {
  const { threads, replies } = replyTree([
    { seq: 2, quote: { seq: 1, deleted: true }, deleted: false },
    { seq: 3, quote: { seq: 2, deleted: false }, deleted: false },
  ]);
  expect(replies.has(2)).toBe(false);
  expect(threads.get(3)).toEqual(new Set([2, 3]));
});
