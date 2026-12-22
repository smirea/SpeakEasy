import { test, expect } from "bun:test";
import {
  agentHandle, availableHandle, channelForPath, channelPath, defaultPreferences, footerAgentProgress, mentionRanges, shouldNotify, workspaceSlug,
  type AgentProgress, type Channel, type Member, type Message,
} from "./index.ts";

test("Workspace URLs cannot shadow the API, old redirects or static assets", () => {
  const reserved = ["api", "_app", "rooms", "threads", "users", "account", "index", "service-worker.js", "favicon.ico"];
  for (const name of reserved) expect(reserved).not.toContain(workspaceSlug(name.toUpperCase()));
});

test("Channel links encode each segment and identify a DM by sorted handles regardless of member IDs", () => {
  const members = [{ id: "a", handle: "scout" }, { id: "b", handle: "patch" }] as Member[];
  const dm = { dm: ["a", "b"] } as Channel;
  expect(channelPath("speakeasy", dm, members)).toBe("/speakeasy/dm/patch/scout");
  expect(channelPath("東京", { name: "旅" } as Channel, members)).toBe("/%E6%9D%B1%E4%BA%AC/%E6%97%85");
});

test("Room links accept composed or decomposed names and trailing slashes", () => {
  const rooms = [{ name: "café" }, { name: "dm" }] as Channel[];
  expect(channelForPath("CAFE\u0301/", rooms, [])).toBe(rooms[0]);
  expect(channelForPath("dm", rooms, [])).toBe(rooms[1]);
  expect(channelForPath("dm/unknown", rooms, [])).toBeUndefined();
});

test("Only visible mentions address members, even when the same handle appears in code or a link", () => {
  const text = "`@scout` [@scout](https://site/@scout) 👋 **@Scout** \\@scout user@scout.test @scouté @lee-2!";
  const ranges = mentionRanges(text);
  expect(ranges.map(m => [m.handle, text.slice(m.start, m.end)])).toEqual([
    ["scout", "@Scout"], ["lee-2", "@lee-2"],
  ]);
  expect(mentionRanges("```sh\n@scout\n```")).toEqual([]);
});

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

test("Reference links, images and definitions never address a member, even when their labels repeat in prose", () => {
  const text = "[x][@scout] [@scout][] [@scout] ![@scout] @scout\n\n[@scout]: https://site/@scout";
  const start = text.indexOf("@scout\n");
  expect(mentionRanges(text)).toEqual([{ handle: "scout", start, end: start + 6 }]);
});

test("Only literal handles written entirely in prose count as mentions", () => {
  const text = "&#64;scout &eacute;@scout @scout.test@example.com";
  const start = text.indexOf("@scout");
  expect(mentionRanges(text)).toEqual([{ handle: "scout", start, end: start + 6 }]);
});

test("Mention offsets follow the original source through nested lists and visible table cells", () => {
  const text = [
    "> - [x] 👋 `@sam`",
    ">   - **@sam**",
    "",
    "| @sam | b |",
    "| --- | --- |",
    "| \\@sam | [@sam](/) | @sam |",
    "| a\\|b | @sam |",
    "",
    "@sam",
  ].join("\r\n");
  expect(mentionRanges(text).map(m => m.start)).toEqual([
    text.indexOf("@sam**"), text.indexOf("@sam | b"), text.indexOf("@sam |\r\n\r\n"), text.lastIndexOf("@sam"),
  ]);
});

test("Generated handles stay within the 32-character limit even when suffixed for collisions", () => {
  const longName = "a".repeat(40);
  const taken = new Set(["a".repeat(32)]);
  const next = availableHandle(longName, h => taken.has(h));
  expect(next.length).toBeLessThanOrEqual(32);
  expect(agentHandle.test(next)).toBe(true);
});

test("Agent-started threads keep their author's most active status on the top-level message while open, whereas human-started threads roll status up only while collapsed", () => {
  const base = { channel: "c", thread: 10, revision: 11, timeline: [] } satisfies Partial<AgentProgress>;
  const queued: AgentProgress = { ...base, agent: "bot", reply: 12, phase: "queued", startedAt: null, updatedAt: null, text: "" };
  const working: AgentProgress = { ...base, agent: "bot", reply: 11, phase: "working", startedAt: 100, updatedAt: 200, text: "Comparing options" };
  const other: AgentProgress = { ...base, agent: "scout", reply: 12, phase: "replying", startedAt: 150, updatedAt: 150, text: "" };

  expect(footerAgentProgress("bot", "agent", [], [queued, working, other], true)).toEqual([working]);
  expect(footerAgentProgress("bot", "agent", [], [queued, working, other], false)).toEqual([working, other]);
  expect(footerAgentProgress("sam", "human", [], [working], true)).toEqual([]);
  expect(footerAgentProgress("sam", "human", [], [working], false)).toEqual([working]);
});
