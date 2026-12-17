import { expect, test } from "bun:test";
import { authority, fallback, type Snapshot } from "./turn.ts";
import { Sessions } from "./session.ts";

test("Instructions require a trusted author and a member origin, even when the sender is the owner", () => {
  const members = [
    { id: "a", kind: "human" as const, name: "Alice", handle: "alice" },
    { id: "b", kind: "agent" as const, name: "Bot", handle: "bot" },
  ];
  const ownerOnly = authority(members, "a");
  const allowed = authority(members, "a", "humans,@bot");
  const owner = { author: "a", origin: "human" as const, deleted: false };
  const bot = { author: "b", origin: "agent" as const, deleted: false };
  expect(ownerOnly(owner)).toBe(true);
  expect(ownerOnly(bot)).toBe(false);
  expect(allowed(bot)).toBe(true);
  expect(allowed({ ...owner, origin: "email" })).toBe(false);
  expect(allowed({ ...bot, origin: "webhook" })).toBe(false);
  expect(allowed({ ...owner, deleted: true })).toBe(false);
});

test("A redelivery keeps the run and reply decision, but a later wake inherits only the channel thread", () => {
  const sessions = new Sessions();
  const first = sessions.begin("travel", "Trip", 2);
  sessions.attach(first, "thread", "r1");
  sessions.handled("travel", 2);
  expect(sessions.begin("travel", "Trip", 2)).toMatchObject({ runId: "r1", handled: 1 });
  sessions.begin("travel", "Trip", 5);
  sessions.handled("travel", 2);
  expect(sessions.get("travel")).toMatchObject({ threadId: "thread", runId: null, handled: 0 });
  expect(sessions.begin("work", "Business", 7).threadId).toBeNull();
});

test("Only the last assistant message of the settled chat run is eligible for automatic posting", () => {
  const snapshot: Snapshot = {
    thread: {
      threadId: "t", activeRunId: null, latestRunId: "next", status: "completed",
      pendingRequestCount: 0, itemCount: 4, archived: false,
    },
    messages: [
      { role: "assistant", runId: "chat", text: "Draft" },
      { role: "user", runId: "chat", text: "Prompt" },
      { role: "assistant", runId: "chat", text: "Answer" },
      { role: "assistant", runId: "next", text: "Unrelated" },
    ],
  };
  expect(fallback(snapshot, "chat")).toBe("Answer");
  snapshot.thread.pendingRequestCount = 1;
  expect(() => fallback(snapshot, "chat")).toThrow();
});
