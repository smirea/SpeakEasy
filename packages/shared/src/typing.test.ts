import { expect, test } from "bun:test";
import { groupTyping, reconcileTyping } from "./typing.ts";

test("Typing reconciliation drops expired entries and keeps the freshest connection per member and scope", () => {
  const result = reconcileTyping(
    [
      { member: "alice", channel: "c1", expires: 900 },
      { member: "alice", channel: "c1", reply: 4, expires: 1500 },
      { member: "alice", channel: "c1", reply: 9, expires: 2200 },
      { member: "alice", channel: "c1", thread: 4, expires: 1800 },
      { member: "bob", channel: "c1", expires: 1000 },
      { member: "carol", channel: "c2", expires: 1200 },
    ],
    1000,
  );
  expect(result).toEqual([
    { member: "alice", channel: "c1", reply: 9 },
    { member: "alice", channel: "c1", thread: 4 },
    { member: "carol", channel: "c2" },
  ]);
});

test("Typing grouping hides the current member and groups typers by reply target", () => {
  expect(
    groupTyping(
      [
        { member: "me", channel: "c1", reply: 5 },
        { member: "alice", channel: "c1", reply: 12 },
        { member: "bob", channel: "c1" },
        { member: "carol", channel: "c1", reply: 12 },
        { member: "dave", channel: "c1", reply: 5 },
      ],
      "me",
    ),
  ).toEqual([
    { members: ["bob"] },
    { reply: 5, members: ["dave"] },
    { reply: 12, members: ["alice", "carol"] },
  ]);
});
