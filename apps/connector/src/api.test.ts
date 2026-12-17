import { expect, test } from "bun:test";
import { queue } from "./api.ts";

test("Pings during a turn coalesce behind its acknowledgement while another channel can proceed", async () => {
  const first = Promise.withResolvers<number>();
  const next = Promise.withResolvers<void>();
  const started: string[] = [];
  const receive = queue(async channel => {
    started.push(channel);
    if (started.length === 1) return first.promise;
    if (channel === "trip") next.resolve();
    return 8;
  });
  receive({ type: "wake", channel: "trip", through: 2 });
  receive({ type: "wake", channel: "trip", through: 5 });
  receive({ type: "wake", channel: "trip", through: 8 });
  receive({ type: "wake", channel: "work", through: 4 });
  expect(started).toEqual(["trip", "work"]);
  first.resolve(2);
  await next.promise;
  expect(started).toEqual(["trip", "work", "trip"]);
});
