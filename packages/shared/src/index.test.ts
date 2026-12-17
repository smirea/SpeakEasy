import { test, expect } from "bun:test";
import { defaultPreferences, shouldNotify, type Channel, type Member, type Message } from "./index.ts";

test("Mentions and replies bypass the agent switch only after opting into notifications and the channel", () => {
  const member = { id: "sam", handle: "sam" } as Member;
  const message = { author: "bot", origin: "agent", text: "@Sam" } as Message;
  const channel = { id: "room", participated: false } as Channel;
  const enabled = { ...defaultPreferences, enabled: true };
  expect(shouldNotify(defaultPreferences, { ...channel, participated: true }, message, member)).toBe(false);
  expect(shouldNotify(enabled, channel, message, member)).toBe(false);
  const manual = { ...enabled, channels: { room: true } };
  expect(shouldNotify(manual, channel, message, member)).toBe(true);
  expect(shouldNotify(manual, channel, { ...message, text: "@sam-2" }, member)).toBe(false);
  expect(
    shouldNotify(
      enabled,
      { ...channel, participated: true },
      {
        ...message,
        text: "",
        quote: {
          seq: 4,
          author: member.id,
          text: "question",
          deleted: false,
        },
      },
      member,
    ),
  ).toBe(true);
  expect(
    shouldNotify({ ...enabled, channels: { room: false } }, { ...channel, participated: true }, message, member),
  ).toBe(false);
});
