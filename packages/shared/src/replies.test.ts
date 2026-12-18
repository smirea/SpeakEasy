import { expect, test } from "bun:test";
import { replyTree } from "./replies.ts";

test("A reply can be followed through siblings, missing parents and unsent descendants", () => {
  const row = (seq: number, parent: number, deleted = false) => ({ seq, quote: { seq: parent }, deleted });
  const { threads, replies } = replyTree([
    row(16, 3), row(17, 16), row(18, 5), row(19, 3), row(20, 17, true), row(-1, 17),
  ]);
  expect(threads.get(-1)).toEqual(new Set([3, 16, 17, 19, -1]));
  expect(threads.get(19)).toBe(threads.get(-1));
  expect(threads.get(18)).toEqual(new Set([5, 18]));
  expect(replies.has(20)).toBe(false);
  expect(replies.get(17)).toBe(16);
});
