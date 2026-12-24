import { test, expect } from "bun:test";
import {
  agentHandle, availableHandle, channelForPath, channelPath, defaultPreferences, findSpaceBySlug, footerAgentProgress,
  inlineRanges, mentionRanges, messageLinkRanges, messagePath, parseMessageLink, patchPreferences, plainTextSummary, shouldNotify, spaceSlugs, workspaceSlug,
  type AgentProgress, type Channel, type Member, type Message, type PreferencesPatch, type ThreadContext,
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

test("Notifications are on by default, a channel's own rule beats the workspace's, and agents only notify about what is meant for you", () => {
  const member = { id: "sam", handle: "sam", kind: "human" } as Member;
  const person = { channel: "room", author: "lee", origin: "human", text: "hi" } as Message;
  const agent = { ...person, author: "bot", origin: "agent" } as Message;
  const notifies = (message: Message, patch: PreferencesPatch = {}, thread?: ThreadContext) =>
    shouldNotify(patchPreferences(defaultPreferences, patch), message, member, undefined, thread);

  expect(notifies(person)).toBe(true);
  expect(notifies({ ...person, author: "sam" })).toBe(false);
  expect(notifies(agent)).toBe(false);
  expect(notifies({ ...agent, text: "@Sam" })).toBe(true);
  expect(notifies({ ...agent, text: "@sam-2" })).toBe(false);
  expect(notifies({ ...agent, quote: { seq: 4, author: "sam", text: "question", deleted: false } })).toBe(true);
  expect(notifies({ ...agent, thread: 4 }, {}, { rootAuthor: "sam" })).toBe(true);

  const mentions = { notify: { level: "mentions" } } as const;
  expect(notifies(person, mentions)).toBe(false);
  expect(notifies({ ...person, text: "@sam" }, mentions)).toBe(true);
  expect(notifies(person, { ...mentions, channelNotify: { room: { level: "all" } } })).toBe(true);
  expect(notifies(person, { ...mentions, channelNotify: { other: { level: "all" } } })).toBe(false);

  const noAgents = { notify: { agents: "never" } } as const;
  expect(notifies({ ...agent, text: "@sam" }, noAgents)).toBe(false);
  expect(notifies({ ...person, text: "@sam" }, noAgents)).toBe(true);
  expect(notifies({ ...agent, text: "@sam" }, { ...noAgents, channelNotify: { room: { agents: "mine" } } })).toBe(true);

  const never = { notify: { level: "never" } } as const;
  expect(notifies({ ...person, text: "@sam" }, never)).toBe(false);
  expect(notifies({ ...agent, text: "@sam" }, never)).toBe(false);
  expect(notifies({ ...agent, text: "@sam" }, { channelNotify: { room: { level: "never" } } })).toBe(false);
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

test("Collapsed threads roll up each agent's most active status to the top-level message and defer to inline replies when open", () => {
  const base = { channel: "c", thread: 10, revision: 11, timeline: [] } satisfies Partial<AgentProgress>;
  const queued: AgentProgress = { ...base, agent: "bot", reply: 12, phase: "queued", startedAt: null, updatedAt: null, text: "" };
  const working: AgentProgress = { ...base, agent: "bot", reply: 11, phase: "working", startedAt: 100, updatedAt: 200, text: "Comparing options" };
  const other: AgentProgress = { ...base, agent: "scout", reply: 12, phase: "replying", startedAt: 150, updatedAt: 150, text: "" };

  expect(footerAgentProgress([], [queued, working, other], true)).toEqual([]);
  expect(footerAgentProgress([], [queued, working, other], false)).toEqual([working, other]);
});

test("Channel references match visible prose while ignoring headings, code, links, entities and escaped hashes", () => {
  const text = [
    "## Heading with #general and @scout ##",
    "`#general` [#general](https://example.com/#general) \\#general &#35;general foo#general",
    "Check **#CAFE\u0301** and #dev_ops with @scout!",
    "```md\n#general\n```",
  ].join("\n");
  const refs = inlineRanges(text);
  expect(refs.map(r => (r.kind === "channel" ? `#${r.channel}` : `@${r.handle}`))).toEqual([
    "#general", "@scout", "#café", "#dev_ops", "@scout",
  ]);
  expect(inlineRanges("# Heading only").length).toBe(0);
});

test("Message deep links round-trip channel and thread targets and reject foreign origins, other workspaces or non-channel routes", () => {
  const members = [{ id: "a", handle: "scout" }, { id: "b", handle: "patch" }] as Member[];
  const general = { name: "general", dm: null } as Channel;
  const dm = { name: "a:b", dm: ["a", "b"] } as Channel;

  const top = messagePath("speakeasy", general, members, 42);
  expect(top).toBe("/speakeasy/general?m=42");
  expect(parseMessageLink("https://speakeasy.stf.lol" + top, "https://speakeasy.stf.lol", "speakeasy")).toEqual({
    seq: 42,
    channelPath: "general",
    path: "/speakeasy/general?m=42",
  });

  const threaded = messagePath("speakeasy", dm, members, 55, 42);
  expect(threaded).toBe("/speakeasy/dm/patch/scout?thread=42&m=55");
  expect(parseMessageLink("https://speakeasy.stf.lol" + threaded, "https://speakeasy.stf.lol", "speakeasy")).toEqual({
    seq: 55,
    thread: 42,
    channelPath: "dm/patch/scout",
    path: "/speakeasy/dm/patch/scout?thread=42&m=55",
  });

  expect(parseMessageLink("https://evil.test/speakeasy/general?m=42", "https://speakeasy.stf.lol", "speakeasy")).toBeNull();
  expect(parseMessageLink("https://speakeasy.stf.lol/other/general?m=42", "https://speakeasy.stf.lol", "speakeasy")).toBeNull();
  expect(parseMessageLink("https://speakeasy.stf.lol/speakeasy/-/lists?m=42", "https://speakeasy.stf.lol", "speakeasy")).toBeNull();
  expect(parseMessageLink("https://speakeasy.stf.lol/speakeasy/general?m=0", "https://speakeasy.stf.lol", "speakeasy")).toBeNull();

  const renamed = { id: "a", name: "Studio", slug: "studio", aliases: ["speakeasy"] };
  const reclaimed = { id: "b", name: "SpeakEasy", slug: "speakeasy" };
  expect(findSpaceBySlug([renamed], "SpeakEasy")).toBe(renamed);
  expect(findSpaceBySlug([renamed, reclaimed], "speakeasy")).toBe(reclaimed);
  expect(parseMessageLink("https://speakeasy.stf.lol" + top, "https://speakeasy.stf.lol", spaceSlugs(renamed))).toEqual({
    seq: 42,
    channelPath: "general",
    path: "/speakeasy/general?m=42",
  });
});

test("Message link scanning finds bare deep links in prose and skips code spans and labeled Markdown links", () => {
  const origin = "https://speakeasy.stf.lol";
  const text = `See (${origin}/team/general?m=42). Ignore \`${origin}/team/general?m=43\` and [msg](${origin}/team/general?m=44).`;
  const ranges = messageLinkRanges(text, origin, "team");
  expect(ranges).toHaveLength(1);
  expect(ranges[0].link.seq).toBe(42);
  expect(text.slice(ranges[0].start, ranges[0].end)).toBe(`${origin}/team/general?m=42`);
});

test("Plain text summaries strip Markdown syntax without mangling underscored identifiers", () => {
  expect(plainTextSummary("## Heading\n- Check **#dev_ops** and [the spec](https://example.com) with `foo_bar`")).toBe(
    "Heading Check #dev_ops and the spec with foo_bar",
  );
});
