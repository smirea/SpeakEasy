import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
  agentLimit, channelForPath, channelPath, mergeMessages, patchPreferences, wakeLimit, type Member, type Participant,
} from "@repo/shared";
import { Store, type Post } from "./store.ts";
import { actions, type Context } from "./actions.ts";
import { Huddles } from "./huddles.ts";
import { defaultRules } from "./wakes.ts";

const endpoint = "https://example.org/wake";

function workspace() {
  const db = new Database(":memory:");
  let now = 1000;
  const store = new Store(
    (sql, ...args) => db.query(sql).all(...args) as never,
    () => now,
  );
  const one = store.addMember("one", "Robin", "human");
  const two = store.addMember("two", "Kim", "human");
  const bot = store.addMember("bot", "Guide", "agent");
  const other = store.addMember("other", "Scout", "agent");
  const queue = store.deliveries;
  queue.create(one.id, bot.id, "secret", endpoint);
  queue.create(two.id, other.id, "secret2", endpoint);
  const channel = store.state(one.id).channels[0].id;
  const send = (
    author: Member,
    text: string,
    options: Partial<Pick<Post, "reply" | "thread" | "channel" | "origin" | "files" | "clientId">> = {},
  ) =>
    store.post({
      author: author.id,
      text,
      channel,
      origin: author.kind,
      at: now++,
      clientId: String(now),
      files: [],
      ...options,
    });
  // What the agent's webhook would be sent now. A repeat needs its minute-long lease to pass.
  const claim = (agent: Member, target = channel) => queue.webhook(agent.id, target)?.wake ?? null;
  return {
    store, one, two, bot, other, queue, channel, send, claim,
    minute: () => (now += 60000), tomorrow: () => (now += 86400000),
  };
}

test("Each member can change channel order and notification settings independently", async () => {
  const { store, one, two, channel } = workspace();
  const ctx = { store, personal() {} } as unknown as Context;
  const save = (changes: object) => actions(
    new Request("https://speakeasy.test/preferences", { method: "POST", body: JSON.stringify(changes) }),
    { member: one, session: "", expires: 2000 },
    ctx,
  );
  const channelOrder = [store.createChannel("design", ""), channel];
  await save({ notify: { sound: false }, channelNotify: { [channel]: { level: "never" } } });
  await save({ channelOrder });
  await save({ notify: { level: "mentions" }, channelNotify: { [channelOrder[0]]: { agents: "never" } } });
  expect(store.state(one.id).preferences).toEqual({
    channelOrder,
    notify: { level: "mentions", agents: "mine", sound: false },
    channelNotify: { [channel]: { level: "never" }, [channelOrder[0]]: { agents: "never" } },
  });
  expect(store.state(two.id).preferences.channelOrder).toBeUndefined();
});

test("Agent renames keep old DM links and mentions tied to the same agent", () => {
  const { store, one, bot, other, send, queue, channel } = workspace();
  const dm = store.direct(bot, other.id);
  store.updateProfile(bot.id, { name: "Atlas" });
  store.createClaim(one.id, "reconnect", bot.id);
  store.claimAgent("reconnect", {
    name: "Navigator", secret: "new secret", tokenHash: "new token", endpoint: "https://example.org/wake",
  });
  const newcomer = store.addMember("new", "Guide", "agent");
  expect(newcomer.handle).toBe("guide-2");
  const { channels, members } = store.state(one.id);
  for (const path of ["dm/guide/scout", "dm/Scout/Atlas/", "dm/navigator/scout"]) {
    const found = channelForPath(path, channels, members);
    expect(found?.id).toBe(dm);
    expect(channelPath("team", found!, members)).toBe("/team/dm/navigator/scout");
  }
  expect(channelForPath("dm/guide/atlas", channels, members)).toBeUndefined();
  expect(channelForPath("dm/guide-2/scout", channels, members)).toBeUndefined();
  const request = send(one, "@guide are you there?");
  expect(queue.webhook(bot.id, channel)?.wake.requests).toEqual([request.seq]);
  const restored = store.updateProfile(bot.id, { name: "Guide" }).member;
  expect(restored.handle).toBe("guide");
  expect(restored.aliases?.sort()).toEqual(["atlas", "navigator"]);
});

test("Reconnecting on demand retires the webhook without losing the agent’s pending requests", () => {
  const { store, one, bot, queue, channel, send } = workspace();
  const reconnect = (tokenHash: string, endpoint: string | null) => {
    store.createClaim(one.id, tokenHash, bot.id);
    return store.claimAgent(tokenHash, { endpoint, tokenHash, secret: "new secret" }).member;
  };
  reconnect("first", "https://example.org/wake");
  const request = send(one, "@Guide check this");
  const job = queue.webhook(bot.id, channel)!;

  expect(reconnect("second", null).id).toBe(bot.id);
  expect(queue.finish(bot.id, channel, job.wake.through, job.endpoint, null)).toBe(false);
  expect(queue.webhook(bot.id, channel)).toBeNull();
  expect(store.state(one.id).integrations.find(i => i.agent === bot.id)).toMatchObject({
    needsToken: false, connected: false, waiting: [channel],
  });
  reconnect("third", "https://example.org/new");
  expect(queue.webhook(bot.id, channel)?.wake.requests).toEqual([request.seq]);
});

test("Every saved edit reaches each addressed agent once and keeps the original request and progress", () => {
  const { store, one, bot, other, queue, channel, send, tomorrow, claim } = workspace();
  queue.connect(bot.id, endpoint, "secret");
  const message = send(one, "Check this");
  store.edit(one.id, message.seq, "Check this @guide @Guide");
  const first = queue.webhook(bot.id, channel)!.wake;
  expect(first.requests).toEqual([message.seq]);
  queue.finish(bot.id, channel, first.through, endpoint, "offline");
  store.edit(one.id, message.seq, "Check this @guide please");
  store.edit(one.id, message.seq, "Check this @guide and @scout");
  tomorrow();
  const retried = queue.webhook(bot.id, channel)!.wake;
  expect(retried).toEqual({
    ...first,
    revisions: undefined,
    superseded: [message.seq],
    note: `Requests [${message.seq}] were already superseded by newer edits; skip them and wait for the next wake.`,
  });
  expect("revisions" in retried).toBe(false);
  queue.finish(bot.id, channel, first.through, endpoint, null);
  queue.updateProgress(bot.id, channel, "Checking", message.seq);
  let previous = first.through;
  for (const [index, text] of ["Check this @guide please", "Check this @guide and @scout"].entries()) {
    const wake = queue.webhook(bot.id, channel)!.wake;
    expect(wake.through).toBeGreaterThan(previous);
    expect(wake.requests).toEqual([message.seq]);
    expect(wake.messages).toMatchObject([{ seq: message.seq, text }]);
    if (index === 0) {
      expect(wake.superseded).toEqual([message.seq]);
      expect(wake.revisions).toBeUndefined();
    } else {
      expect(wake.superseded).toBeUndefined();
      expect(wake.revisions).toEqual({ [String(message.seq)]: wake.through });
    }
    queue.finish(bot.id, channel, wake.through, endpoint, null);
    previous = wake.through;
  }
  expect(claim(other)?.requests).toEqual([message.seq]);
  expect(queue.progress().filter(p => p.agent === bot.id)).toMatchObject([{ reply: message.seq, text: "Checking" }]);
  store.edit(one.id, message.seq, "Check this @guide and @scout");
  expect(queue.webhook(bot.id, channel)).toBeNull();
  send(bot, "Done", { reply: message.seq });
  store.edit(one.id, message.seq, "Check this @scout");
  expect(queue.webhook(bot.id, channel)).toBeNull();
  store.edit(one.id, message.seq, "Check again @guide");
  expect(queue.webhook(bot.id, channel)?.wake.requests).toEqual([message.seq]);
});

test("An answer to an older revision cannot close a revised request", () => {
  const { store, one, bot, queue, channel, send } = workspace();
  const question = send(one, "@guide where?");
  const answer = (revision: number) => store.post({
    channel, author: bot.id, origin: "agent", clientId: `answer:${question.seq}:${revision}`,
    reply: question.seq, text: "Here", files: [], at: store.now(),
  });
  store.edit(one.id, question.seq, "@guide where exactly?");
  const [current] = queue.progress();
  expect(() => answer(question.seq)).toThrow();
  expect(queue.progress()).toEqual([current]);
  expect(answer(current.revision).quote?.seq).toBe(question.seq);
  expect(queue.progress()).toEqual([]);
});

test("A queued edit keeps its text outside the history window and deletion redacts pending edits", () => {
  const { store, one, bot, queue, channel, send, claim } = workspace();
  const old = send(one, "Initial");
  for (let i = 0; i < wakeLimit; i++) send(one, String(i));
  store.edit(one.id, old.seq, "@guide check this");
  const first = claim(bot)!;
  expect(first.edit).toBe(old.seq);
  expect(first.more).toBe(true);
  expect(first.messages).toHaveLength(wakeLimit);
  expect(first.messages[0]).toMatchObject({ seq: old.seq, text: "@guide check this" });
  queue.ack(bot.id, channel, first.through);
  store.edit(one.id, old.seq, "@guide private");
  store.edit(one.id, old.seq, null);
  const batch = claim(bot)!;
  expect(batch.requests).toEqual([]);
  expect(batch.messages).toEqual([]);
});

test("Edits follow reply, subscription and DM routing without exposing later text in an earlier delivery", () => {
  const { store, one, bot, other, queue, channel, send, claim } = workspace();
  queue.settings(one.id, bot.id, { ...defaultRules, direct: false, channels: { [channel]: ["human"] } }, endpoint);
  const parent = send(other, "What time?");
  const reply = send(one, "Ten", { reply: parent.seq });
  store.edit(one.id, reply.seq, "Eleven");
  for (const agent of [bot, other]) {
    const original = claim(agent)!;
    expect(original.messages.at(-1)?.text).toBe("Ten");
    queue.ack(agent.id, channel, original.through);
    const edited = claim(agent)!;
    expect(edited.requests).toEqual(agent === bot ? [] : [reply.seq]);
    expect(edited.messages).toMatchObject([{ seq: reply.seq, text: "Eleven" }]);
    }
  const dm = store.direct(bot, other.id);
  const dmMessage = send(bot, "When?", { channel: dm });
  queue.ack(other.id, dm, claim(other, dm)!.through);
  store.edit(bot.id, dmMessage.seq, "When tomorrow?");
  expect(claim(other, dm)?.requests).toEqual([dmMessage.seq]);
  expect(claim(bot, dm)).toBeNull();
});

test("An edit behind an in-flight webhook delivers the original message in the next batch", () => {
  const { store, one, bot, queue, channel, send } = workspace();
  queue.connect(bot.id, endpoint, "secret");
  const old = send(one, "Earlier question");
  const next = send(one, "@guide newer question");
  const first = queue.webhook(bot.id, channel)!;
  store.edit(one.id, old.seq, "@guide earlier question");
  queue.finish(bot.id, channel, first.wake.through, endpoint, null);
  expect(queue.progress().find(p => p.reply === old.seq)?.phase).toBe("queued");
  const second = queue.webhook(bot.id, channel)!.wake;
  expect(second.through).toBeGreaterThan(next.seq);
  expect(second.requests).toEqual([old.seq]);
  expect(second.messages).toMatchObject([{ seq: old.seq, text: "@guide earlier question" }]);
  queue.finish(bot.id, channel, second.through, endpoint, null);
  expect(queue.progress().find(p => p.reply === old.seq)?.phase).toBe("replying");
  queue.updateProgress(bot.id, channel, "", next.seq);
  store.edit(one.id, next.seq, "newer question");
  store.edit(one.id, next.seq, "@guide newer question");
  expect(queue.webhook(bot.id, channel)?.wake.requests).toEqual([next.seq]);
});

test("A mid-turn wake stays queued and a reconnect cannot advance past unacknowledged messages", () => {
  const { one, two, bot, queue, channel, send, claim, minute } = workspace();
  send(one, "ideas");
  const trigger = send(two, "@Guide?");
  const first = claim(bot)!;
  expect(first.messages.map(m => m.author)).toEqual([one.id, two.id]);
  const answer = send(bot, "which day?");
  send(one, "Friday", { reply: answer.seq });
  const next = send(two, "@guide Saturday");
  minute();
  expect(claim(bot)?.through).toBe(trigger.seq);
  expect(() => queue.ack(bot.id, channel, next.seq)).toThrow();
  queue.ack(bot.id, channel, first.through);
  const second = claim(bot)!;
  expect(second.messages.map(m => m.text)).toEqual(["which day?", "Friday", "@guide Saturday"]);
  queue.ack(bot.id, channel, next.seq);
  expect(queue.nextDue()).toBeNull();
});

test("Waiting channels stay visible to everyone until their last delivery is acknowledged", () => {
  const { store, one, two, bot, queue, channel, send, claim } = workspace();
  const pending = () => store.state(two.id).integrations.find(i => i.agent === bot.id)!.waiting;
  queue.pause(bot.id, true);
  send(one, "@guide plan a route");
  expect(pending()).toEqual([channel]);
  queue.pause(bot.id, false);
  const first = claim(bot)!;
  send(two, "@guide add a stop");
  queue.ack(bot.id, channel, first.through);
  expect(pending()).toEqual([channel]);
  queue.ack(bot.id, channel, claim(bot)!.through);
  expect(pending()).toEqual([]);
});

test("An agent answer follows the requester's self-replies without a second wake and closes the original request", () => {
  const { one, two, bot, queue, channel, send } = workspace();
  queue.connect(bot.id, "https://example.org/wake", "secret");
  const request = send(one, "@guide plan our trip");
  const job = queue.webhook(bot.id, channel)!;
  queue.finish(bot.id, channel, job.wake.through, job.endpoint, null);
  const details = send(one, "Here are some recommendations", { reply: request.seq });
  const photo = send(one, "", {
    reply: details.seq, files: [{ key: "photo", name: "tips.png", type: "image/png", size: 123 }],
  });
  send(two, "Unrelated conversation");
  expect(queue.webhook(bot.id, channel)).toBeNull();
  expect(queue.updateProgress(bot.id, channel, "Checking the tips", request.seq)).toBe(true);
  expect(send(bot, "Trip planned", { reply: request.seq }).quote?.seq).toBe(photo.seq);
  expect(queue.progress()).toEqual([]);
});

test("Editing a request removes only its agent answers, including answers shown under a self-reply", () => {
  const { store, one, two, bot, other, send, channel, queue, claim } = workspace();
  const request = send(one, "@guide @scout plan a trip");
  queue.ack(bot.id, channel, claim(bot)!.through);
  const detail = send(one, "By train", { reply: request.seq });
  const answer = send(bot, "Train schedule", { reply: request.seq });
  expect(answer.quote?.seq).toBe(detail.seq);
  const human = send(two, "How about a bus?", { reply: request.seq });
  const second = send(other, "Train fares", { reply: request.seq });
  const forwarded = send(bot, "Alert", { reply: request.seq, origin: "webhook" });
  const discussion = send(one, "Thanks", { reply: answer.seq });
  const separate = send(other, "Details", { reply: detail.seq });
  const before = store.snapshot(one.id, 0);
  expect(() => store.edit(two.id, request.seq, "Cancel")).toThrow();
  store.edit(one.id, request.seq, request.text);
  expect(store.message(answer.seq).deleted).toBe(false);
  expect(store.message(second.seq).deleted).toBe(false);

  store.edit(one.id, request.seq, "@guide plan a different trip");
  const delta = store.snapshot(one.id, before.state.seq);
  expect(new Set(delta.messages.filter(m => m.deleted).map(m => m.seq))).toEqual(new Set([answer.seq, second.seq]));
  expect(mergeMessages(before.messages, delta.messages, before.state.seq)).toEqual(store.history(channel));
  expect(store.message(discussion.seq).quote?.deleted).toBe(true);
  for (const kept of [detail, human, forwarded, discussion, separate])
    expect(store.message(kept.seq).deleted).toBe(false);
  expect(claim(bot)).toMatchObject({ edit: request.seq, requests: [request.seq, discussion.seq] });
  const replacement = send(bot, "New schedule", { reply: request.seq });
  expect(store.message(replacement.seq).deleted).toBe(false);
  store.edit(one.id, request.seq, "No agent needed");
  expect(store.message(replacement.seq).deleted).toBe(true);
});

test("People can delete agent replies to their own messages but cannot edit them or delete other replies", () => {
  const { store, one, two, bot, other, send } = workspace();
  const request = send(two, "@guide plan a trip");
  const detail = send(two, "By train", { reply: request.seq });
  const answer = send(bot, "Train schedule", { reply: request.seq });
  const human = send(one, "Another option", { reply: detail.seq });
  const webhook = send(bot, "Notification", { origin: "webhook", reply: detail.seq });
  const followUp = send(other, "More trains", { reply: answer.seq });

  expect(() => store.edit(two.id, answer.seq, "Changed")).toThrow();
  expect(() => store.edit(one.id, answer.seq, null)).toThrow();
  expect(() => store.edit(two.id, human.seq, null)).toThrow();
  expect(() => store.edit(two.id, webhook.seq, null)).toThrow();
  expect(() => store.edit(bot.id, followUp.seq, null)).toThrow();
  store.edit(two.id, detail.seq, null);
  expect(store.edit(two.id, answer.seq, null).message.deleted).toBe(true);
});

test("An admin can delete any message without granting edit access", () => {
  const { store, one, two, bot, send } = workspace();
  const human = send(two, "Hello");
  const agent = send(bot, "Background update");
  expect(() => store.edit(one.id, agent.seq, null)).toThrow();
  expect(() => store.edit(one.id, human.seq, "Changed", { admin: true })).toThrow();
  for (const message of [human, agent, send(bot, "Update", { origin: "webhook" }), send(two, "Mail", { origin: "email" })]) {
    expect(store.edit(one.id, message.seq, null, { admin: true }).message.deleted).toBe(true);
  }
});

test("A rethreaded answer keeps only its own status timeline until the answer is deleted", () => {
  const { store, one, bot, other, queue, channel, send, claim } = workspace();
  const request = send(one, "@guide @scout plan a trip");
  const second = send(one, "@guide check flights");
  queue.ack(bot.id, channel, claim(bot)!.through);
  const startedAt = store.now();
  queue.updateProgress(other.id, channel, "Checking routes", request.seq);
  queue.updateProgress(bot.id, channel, "Checking flights", second.seq);
  queue.updateProgress(bot.id, channel, "Planning", request.seq);
  const detail = send(one, "Include the pyramids", { reply: request.seq });
  queue.updateProgress(bot.id, channel, "Planning", request.seq);
  queue.updateProgress(bot.id, channel, "Adding pyramids", request.seq);
  const timeline = [{ at: startedAt, text: "Planning" }, { at: store.now(), text: "Adding pyramids" }];
  const before = store.seq();
  const answer = send(bot, "Itinerary", { reply: request.seq });
  expect(answer.quote?.seq).toBe(detail.seq);
  expect(answer.progress).toEqual({ startedAt, timeline });
  expect(store.snapshot(one.id, before).messages[0].progress).toEqual(answer.progress);
  store.edit(bot.id, answer.seq, "Updated itinerary");
  expect(store.history(channel).at(-1)?.progress).toEqual(answer.progress);
  expect(store.edit(bot.id, answer.seq, null).message.progress).toBeUndefined();
});

test("An agent answer stops before a branch, a different author or a separate request", () => {
  const { one, two, bot, queue, send } = workspace();
  const first = send(one, "@guide plan a trip");
  send(one, "North", { reply: first.seq });
  send(one, "South", { reply: first.seq });
  expect(send(bot, "Both", { reply: first.seq }).quote?.seq).toBe(first.seq);

  const second = send(one, "@guide check hotels");
  send(two, "My suggestion", { reply: second.seq });
  expect(send(bot, "Hotels", { reply: second.seq }).quote?.seq).toBe(second.seq);

  const third = send(one, "@guide compare fares");
  const separate = send(one, "@guide also check dates", { reply: third.seq });
  expect(send(bot, "Fares", { reply: third.seq }).quote?.seq).toBe(third.seq);
  expect(queue.progress().map(p => p.reply)).toEqual([separate.seq]);
});

test("A wake groups open requests for its agent, but each reply closes only its own progress", () => {
  const { store, one, two, bot, other, queue, channel, send, claim } = workspace();
  const first = send(one, "@guide and @scout, compare routes");
  send(two, "Some context");
  const second = send(two, "@guide check times");
  const progress = () => store.state(one.id).progress;
  queue.pause(bot.id, true);
  expect(progress().map(p => p.phase)).toEqual(["queued", "queued", "queued"]);
  queue.pause(bot.id, false);
  const wake = claim(bot)!;
  expect(wake.requests).toEqual([first.seq, second.seq]);
  expect(claim(other)?.requests).toEqual([first.seq]);
  queue.ack(bot.id, channel, wake.through);
  expect(progress().filter(p => p.phase === "replying")).toHaveLength(2);
  const started = store.now();
  expect(progress()[0].startedAt).toBe(started);
  send(one, "More context");
  const comparing = store.now();
  queue.updateProgress(bot.id, channel, "Comparing", first.seq);
  send(bot, "Unrelated update");
  queue.updateProgress(bot.id, channel, "Comparing", first.seq);
  queue.updateProgress(bot.id, channel, "Checking transfers", first.seq);
  const resumed = store.snapshot(two.id, store.seq()).state.progress;
  expect(resumed[0]).toMatchObject({ startedAt: started, text: "Checking transfers", phase: "working" });
  expect(resumed[0].timeline).toEqual([
    { at: comparing, text: "Comparing" },
    { at: store.now(), text: "Checking transfers" },
  ]);
  expect(resumed[0].updatedAt).toBeGreaterThan(started);
  send(bot, "Reply", { reply: first.seq, origin: "webhook" });
  expect(progress()).toHaveLength(3);
  send(bot, "Take the train", { reply: first.seq });
  expect(progress().map(p => [p.agent, p.reply])).toEqual([[other.id, first.seq], [bot.id, second.seq]]);
  expect(() => queue.updateProgress(bot.id, channel, "Late", first.seq)).toThrow();
  expect(() => queue.updateProgress(other.id, channel, "Wrong agent", second.seq)).toThrow();
  expect(() => queue.updateProgress(bot.id, store.createChannel("another", ""), "Wrong channel", second.seq)).toThrow();
  queue.updateProgress(other.id, channel, "", first.seq);
  expect(queue.updateProgress(other.id, channel, "", first.seq)).toBe(false);
  store.edit(two.id, second.seq, null);
  expect(progress()).toEqual([]);
});

test("Stale delivered requests age out without losing paused deliveries or work still getting updates", () => {
  const { one, bot, other, queue, channel, send, tomorrow, claim } = workspace();
  const old = send(one, "@guide and @scout, any ideas?");
  const current = send(one, "@guide ongoing work");
  queue.pause(other.id, true);
  queue.ack(bot.id, channel, claim(bot)!.through);
  for (let day = 0; day < 8; day++) {
    tomorrow();
    queue.updateProgress(bot.id, channel, "Checking", current.seq);
  }
  const next = send(one, "@guide another request");
  queue.ack(bot.id, channel, claim(bot)!.through);
  expect(queue.progress().map(p => [p.agent, p.reply])).toEqual([
    [other.id, old.seq], [bot.id, current.seq], [bot.id, next.seq],
  ]);
});

test("Webhook batches carry request, author, revision and reply-note context without full workspace dumps", () => {
  const { store, one, bot, queue, channel, send } = workspace();
  queue.connect(bot.id, "https://example.org/wake", "secret");
  const first = send(one, "@guide First private question");
  const files = [{ name: "tips.png", key: "photo", type: "image/png", size: 123 }];
  const photo = send(one, "", { reply: first.seq, files });
  const second = send(one, "@guide Second question");
  const { wake } = queue.webhook(bot.id, channel)!;
  expect(wake).toEqual({
    me: bot.id, owner: one.id, channel: { id: channel, name: store.channel(channel, bot.id).name },
    authors: { [one.id]: { name: one.name, handle: one.handle } },
    requests: [first.seq, second.seq],
    revisions: { [String(first.seq)]: first.seq, [String(second.seq)]: second.seq },
    through: second.seq, more: false,
    messages: [
      { seq: first.seq, author: one.id, origin: "human", at: first.at, text: first.text },
      { seq: photo.seq, author: one.id, origin: "human", at: photo.at, text: "", quote: { seq: first.seq }, files },
      { seq: second.seq, author: one.id, origin: "human", at: second.at, text: second.text },
    ],
    note: `Reply to open requests [${first.seq},${second.seq}] in SpeakEasy via send_message (channel:"${channel}", clientId:"answer:<seq>:<revision>" from revisions) or delegate_task — nobody reads your host chat.`,
  });
  queue.finish(bot.id, channel, wake.through, "https://example.org/wake", null);
  const reply = send(one, "@guide Follow-up in thread", { thread: first.seq });
  const single = queue.webhook(bot.id, channel)!.wake;
  expect(single.revisions).toEqual({ [String(reply.seq)]: reply.seq });
  expect(single.note).toBe(
    `Reply in SpeakEasy via send_message({channel:"${channel}",reply:${reply.seq},thread:${first.seq},clientId:"answer:${reply.seq}:${reply.seq}",text:"..."}) or delegate_task (or clear with set_status text:"") — nobody reads your host chat.`,
  );
});

test("External text cannot address an agent unless its integration listens to that origin in this channel", () => {
  const { one, bot, queue, channel, send, claim } = workspace();
  const reply = send(bot, "hello");
  send(one, "@guide", { origin: "email", reply: reply.seq });
  send(one, "@guide", { origin: "webhook" });
  send(one, "a@guide.test or @guide-alt");
  expect(claim(bot)).toBeNull();
  queue.settings(one.id, bot.id, { ...defaultRules, channels: { [channel]: ["email"] } }, endpoint);
  send(one, "flight", { origin: "email" });
  const wake = claim(bot)!;
  expect(wake.messages.map(m => m.origin)).toEqual(["agent", "email", "webhook", "human", "email"]);
});

test("Listening to the owner covers all they post, mail they forward included, and can be narrowed to that mail", () => {
  const { store, one, two, other, bot, queue, channel, send, claim } = workspace();
  const mail = store.createChannel("mail", "");
  queue.settings(one.id, bot.id, { ...defaultRules, channels: { [channel]: ["owner"], [mail]: ["owner-email"] } }, endpoint);
  send(two, "lunch?");
  send(other, "booked");
  send(two, "newsletter", { origin: "email" });
  expect(claim(bot)).toBeNull();
  const own = send(one, "dinner?");
  expect(claim(bot)).toMatchObject({ through: own.seq, requests: [] });
  queue.ack(bot.id, channel, own.seq);
  const forwarded = send(one, "tickets", { origin: "email" });
  expect(claim(bot)?.through).toBe(forwarded.seq);
  send(one, "look at this", { channel: mail });
  send(two, "tickets", { channel: mail, origin: "email" });
  expect(claim(bot, mail)).toBeNull();
  const only = send(one, "tickets", { channel: mail, origin: "email" });
  expect(claim(bot, mail)?.through).toBe(only.seq);
});

test("A wake names all mail its agent was listening for when it arrived, however much was said since", () => {
  const { one, two, bot, queue, channel, send, claim } = workspace();
  send(one, "old booking", { origin: "email" });
  queue.settings(one.id, bot.id, { ...defaultRules, channels: { [channel]: ["owner-email"] } }, endpoint);
  queue.pause(bot.id, true);
  const own = send(one, "tickets", { origin: "email" });
  send(two, "newsletter", { origin: "email" });
  for (let i = 0; i < wakeLimit; i++) send(two, "chat");
  const asked = send(two, "@guide when do we leave?");
  queue.settings(one.id, bot.id, defaultRules, endpoint);
  queue.pause(bot.id, false);
  expect(claim(bot)).toMatchObject({ emails: [own.seq], requests: [asked.seq], more: true });
  queue.ack(bot.id, channel, asked.seq);
  send(two, "@guide thanks");
  expect(claim(bot)?.emails).toBeUndefined();
});

test("Agents answering each email once are never stopped as a loop, but further replies to it count", () => {
  const { store, one, bot, other, queue, channel, send, claim } = workspace();
  for (const agent of [bot, other])
    queue.settings(agent.id, agent.id, { ...defaultRules, channels: { [channel]: ["email"] } }, endpoint);
  queue.pause(other.id, true);
  const mails = Array.from({ length: agentLimit }, () => send(one, "tickets", { origin: "email" }).seq);
  for (const seq of mails) send(bot, "Added them", { reply: seq, clientId: `email:${seq}` });
  queue.pause(other.id, false);
  expect(claim(other)?.emails).toEqual(mails);
  for (let i = 0; i < agentLimit; i++) send(bot, "And another thing", { reply: mails[0] });
  expect(store.channel(channel, one.id).stopped).toBe(true);
});

test("A private message wakes the other agent even when mentions are off", () => {
  const { store, one, bot, other, queue, send, claim } = workspace();
  queue.settings(one.id, bot.id, { ...defaultRules, direct: false }, endpoint);
  const channel = store.direct(other, bot.id);
  const asked = send(other, "Can you check the trains?", { channel });
  expect(claim(bot, channel)?.requests).toEqual([asked.seq]);
});

test("A new agent listens where its setup says, and a claim that names a DM leaves no agent behind", () => {
  const { store, one, bot, other, channel, send, claim } = workspace();
  const setUp = (digest: string, channels: Record<string, ["owner"]>) => {
    store.createClaim(one.id, digest, null);
    return store.claimAgent(digest, { name: "Nova", tokenHash: digest, secret: "secret", endpoint, channels });
  };
  const before = store.members().length;
  expect(() => setUp("first", { [store.direct(bot, other.id)]: ["owner"] })).toThrow();
  expect(store.members()).toHaveLength(before);
  const { member } = setUp("second", { [channel]: ["owner"] });
  const message = send(one, "hello");
  expect(claim(member)?.through).toBe(message.seq);
});

test("A daily budget counts distinct deliveries across channels and retries do not consume extra wakes", () => {
  const { store, one, bot, queue, channel, send, tomorrow, claim, minute } = workspace();
  const another = store.createChannel("trip", "");
  queue.settings(one.id, bot.id, { ...defaultRules, budget: 1 }, endpoint);
  send(one, "@guide");
  queue.pause(bot.id, true);
  expect(claim(bot)).toBeNull();
  queue.pause(bot.id, false);
  const first = claim(bot)!;
  minute();
  expect(claim(bot)?.through).toBe(first.through);
  queue.ack(bot.id, channel, first.through);
  send(one, "@guide", { channel: another });
  expect(claim(bot, another)).toBeNull();
  tomorrow();
  send(one, "@guide", { channel: another });
  expect(claim(bot, another)?.messages).toHaveLength(2);
});

test("Only a person resets an agent loop, and everybody can read an agent DM but only its pair can write", () => {
  const { store, one, bot, other, queue, send, claim } = workspace();
  const channel = store.direct(bot, other.id);
  expect(store.direct(other, bot.id)).toBe(channel);
  expect(() => send(one, "hello", { channel })).toThrow();
  for (let i = 0; i < agentLimit; i++) send(i % 2 ? bot : other, "yes", { channel });
  expect(store.state(one.id).channels.find(c => c.id === channel)?.unread).toBe(agentLimit);
  expect(claim(other, channel)).toBeNull();
  expect(() => queue.continueDirect(bot, channel)).toThrow();
  queue.continueDirect(one, channel);
  expect(claim(other, channel)?.through).toBe(store.history(channel).at(-1)?.seq);
});

test("Wake delivery keeps the newest fifty lines and older context is reachable by cursor", () => {
  const { store, one, bot, channel, send, claim } = workspace();
  for (let i = 0; i < wakeLimit; i++) send(one, String(i));
  send(one, "@guide now");
  const wake = claim(bot)!;
  expect(wake.more).toBe(true);
  expect(wake.messages).toHaveLength(wakeLimit);
  expect(store.history(channel, wake.messages[0].seq).map(m => m.text)).toEqual(["0"]);
});

test("A replay of edits, deletes and reactions matches a fresh read including quotes and unread counts", () => {
  const { store, one, two, channel, send } = workspace();
  const first = send(one, "old");
  const second = send(one, "answer", { reply: first.seq });
  const third = send(one, "wrong");
  const before = store.snapshot(two.id, 0);
  store.edit(one.id, first.seq, "new");
  store.react(one.id, second.seq, "🔥");
  store.react(two.id, second.seq, ":fire:");
  expect(store.message(second.seq).reactions["🔥"]).toEqual([one.id, two.id]);
  store.edit(one.id, third.seq, null);
  const delta = store.snapshot(two.id, before.state.seq);
  expect(delta.reset).toBe(false);
  expect(mergeMessages(before.messages, delta.messages)).toEqual(store.history(channel));
  expect(store.message(second.seq).quote?.text).toBe("new");
  expect(delta.state.channels[0].unread).toBe(2);
  store.markRead(two.id, channel, third.seq);
  store.markRead(two.id, channel, first.seq);
  expect(store.channel(channel, two.id).unread).toBe(0);
});

test("The app icon counts the unread messages that notify someone, and nothing they muted, read or had no part in", () => {
  const { store, one, two, bot, send } = workspace();
  const quiet = store.createChannel("quiet", "");
  const asked = send(one, "@guide where to?");
  send(two, "The beach!");
  send(bot, "Thinking");
  send(bot, "Try Lisbon", { reply: asked.seq });
  const last = send(bot, "Or Porto", { thread: asked.seq });
  send(two, "Psst", { channel: quiet });
  expect(store.waiting(one.id)).toBe(4);
  const mute = patchPreferences(store.preferences(one.id), { channelNotify: { [quiet]: { level: "never" } } });
  store.sql("UPDATE members SET preferences=? WHERE id=?", JSON.stringify(mute), one.id);
  expect(store.waiting(one.id)).toBe(3);
  store.markRead(one.id, last.channel, last.seq);
  expect(store.waiting(one.id)).toBe(0);
});

test("An edit outside the loaded history updates its quote without moving the paging cursor past unseen messages", () => {
  const { store, one, two, send, channel } = workspace();
  const question = send(one, "When?");
  for (let i = 0; i < 60; i++) send(one, String(i));
  send(two, "Tomorrow", { reply: question.seq });
  const page = store.snapshot(two.id, 0);
  store.edit(one.id, question.seq, "Which day?");
  send(one, "Thanks!");
  const replay = store.snapshot(two.id, page.state.seq);
  const merged = mergeMessages(page.messages, replay.messages, page.state.seq);
  expect(merged.at(-2)?.quote?.text).toBe("Which day?");
  expect(merged.at(-1)?.text).toBe("Thanks!");
  expect(merged[0].seq).toBe(page.messages[0].seq);
  const earlier = store.history(channel, merged[0].seq);
  expect([...earlier, ...merged].map(m => m.seq)).toEqual(store.history(channel, undefined, 100).map(m => m.seq));
});

test("Only agents may publish pages and updating one preserves previous versions and other channels", () => {
  const { store, one, bot, other, channel } = workspace();
  const page = { title: "Trip", channel, format: "markdown" as const, key: "first" };
  expect(() => store.publish(one, page)).toThrow();
  const first = store.publish(bot, page);
  store.publish(other, { ...page, id: first.id, key: "next" });
  expect(() => store.publish(bot, { ...first, channel: store.createChannel("elsewhere", "") })).toThrow();
  expect(store.versions(first.id).map(p => p.key)).toEqual(["next", "first"]);
  expect(store.artifacts().map(p => p.author)).toEqual([other.id]);
});

test("Only a delivered webhook advances its cursor and the next alarm retains other pending jobs", () => {
  const { store, one, bot, channel, queue, send, tomorrow } = workspace();
  const url = "https://example.org/hook";
  const another = store.createChannel("work", "");
  queue.settings(one.id, bot.id, defaultRules, url);
  const first = send(one, "@guide");
  send(one, "@guide", { channel: another });
  const job = queue.webhook(bot.id, channel)!;
  queue.finish(bot.id, channel, job.wake.through, url, "failed");
  expect(store.state(one.id).progress.find(p => p.reply === first.seq)).toMatchObject({ phase: "retrying", startedAt: null });
  expect(queue.due().map(j => j.channel)).toEqual([another]);
  tomorrow();
  expect(queue.webhook(bot.id, channel)?.wake.through).toEqual(first.seq);
  queue.finish(bot.id, channel, first.seq, url, null);
  expect(store.state(one.id).progress.find(p => p.reply === first.seq)).toMatchObject({ phase: "replying", startedAt: store.now() });
  expect(queue.due().map(j => j.channel)).toEqual([another]);
});

test("Saving or resuming a stopped DM leaves no alarm until a person continues the waiting webhook", () => {
  const { store, one, bot, other, queue, send } = workspace();
  const channel = store.direct(bot, other.id);
  const endpoint = "https://example.org/hook";
  for (let i = 0; i < agentLimit; i++) send(i % 2 ? other : bot, "yes", { channel });
  queue.settings(one.id, bot.id, defaultRules, endpoint);
  expect(queue.nextDue()).toBeNull();
  queue.pause(bot.id, true);
  queue.pause(bot.id, false);
  expect(queue.webhook(bot.id, channel)).toBeNull();
  expect(queue.nextDue()).toBeNull();
  queue.continueDirect(one, channel);
  expect(queue.due().map(w => w.channel)).toEqual([channel]);
  expect(queue.webhook(bot.id, channel)?.wake.through).toBe(store.history(channel).at(-1)?.seq);
});

test("A human breaking a channel loop does not replay queued agent mentions", () => {
  const { store, one, bot, other, send, claim } = workspace();
  for (let i = 0; i < agentLimit; i++) send(other, "@guide");
  expect(claim(bot)).toBeNull();
  send(one, "enough");
  expect(store.state(one.id).progress).toEqual([]);
  expect(claim(bot)).toBeNull();
  const fresh = send(one, "@guide please recap");
  expect(claim(bot)?.through).toBe(fresh.seq);
});

test("Paused mentions coalesce and an agent gets its next wake at UTC midnight after exhausting its budget", () => {
  const { store, one, bot, queue, send, channel, tomorrow, claim } = workspace();
  const another = store.createChannel("work", "");
  queue.settings(one.id, bot.id, { ...defaultRules, budget: 1 }, endpoint);
  queue.pause(bot.id, true);
  send(one, "@guide");
  const last = send(one, "@guide again");
  expect(queue.nextDue()).toBeNull();
  queue.pause(bot.id, false);
  expect(claim(bot)?.through).toBe(last.seq);
  send(one, "@guide next");
  queue.ack(bot.id, channel, last.seq);
  const next = send(one, "@guide too", { channel: another });
  expect(queue.nextDue()).toBe(86400000);
  tomorrow();
  expect(queue.due().map(w => w.channel).sort()).toEqual([channel, another].sort());
  expect(claim(bot, another)?.through).toBe(next.seq);
  expect(claim(bot)).toBeNull();
  queue.ack(bot.id, another, next.seq);
  expect(queue.nextDue()).toBe(2 * 86400000);
});

test("New mentions and settings saves preserve webhook backoff and the next batch waits for quota", () => {
  const { one, bot, queue, send, channel, tomorrow } = workspace();
  const endpoint = "https://example.org/hook";
  const rules = { ...defaultRules, budget: 1 };
  queue.settings(one.id, bot.id, rules, endpoint);
  const first = send(one, "@guide");
  const job = queue.webhook(bot.id, channel)!;
  queue.finish(bot.id, channel, job.wake.through, endpoint, "failed");
  const retry = queue.nextDue();
  const next = send(one, "@guide again");
  queue.settings(one.id, bot.id, rules, endpoint);
  expect(queue.nextDue()).toBe(retry);
  expect(queue.webhook(bot.id, channel)).toBeNull();
  tomorrow();
  expect(queue.webhook(bot.id, channel)?.wake.through).toBe(first.seq);
  queue.finish(bot.id, channel, first.seq, endpoint, null);
  expect(queue.webhook(bot.id, channel)?.wake.through).toBe(next.seq);
  queue.finish(bot.id, channel, next.seq, endpoint, null);
  const deferred = send(one, "@guide after quota");
  expect(queue.nextDue()).toBe(2 * 86400000);
  tomorrow();
  expect(queue.webhook(bot.id, channel)?.wake.through).toBe(deferred.seq);
});

test("A late workspace grant cannot restore a revoked session or block another device", () => {
  const { store } = workspace();
  const user = { id: "new", name: "Pat", email: "pat@example.org" };
  const phone = { digest: "phone", expires: 10000 };
  const laptop = { digest: "laptop", expires: 10000 };
  store.revoke(phone.digest, phone.expires);
  store.grant(user, [phone, laptop]);
  expect(store.session(phone.digest)).toBeUndefined();
  expect(store.session(laptop.digest)?.member).toBe(user.id);
  store.revoke(laptop.digest, laptop.expires);
  store.grant(user, [laptop]);
  expect(store.session(laptop.digest)).toBeUndefined();
});

test("Joining leaves nothing unread, and removing someone ends their access and their agents’ but keeps what they wrote", () => {
  const { store, one, two, bot, queue, channel, send } = workspace();
  const known = send(two, "Welcome!");
  const user = { id: "new", name: "Pat", email: "pat@example.org" };
  const login = { digest: "phone", expires: 10000 };
  store.grant(user, [login]);
  expect(store.channel(channel, user.id).unread).toBe(0);
  expect(store.history(channel).map(m => m.seq)).toEqual([known.seq]);
  send(two, "Lunch?");
  expect(store.channel(channel, user.id).unread).toBe(1);

  store.sql("UPDATE members SET token='token' WHERE id=?", bot.id);
  const asked = send(one, "@guide plan a trip");
  expect(store.removeMember(one.id).sort()).toEqual([bot.id, one.id].sort());
  expect(queue.due()).toEqual([]);
  expect(queue.list(two.id).map(i => i.owner)).toEqual([two.id]);
  expect(store.sql("SELECT 1 FROM members WHERE token='token'")).toEqual([]);
  expect(store.message(asked.seq)).toMatchObject({ author: one.id, text: asked.text });
  expect(store.members().filter(m => m.removed).map(m => m.id).sort()).toEqual([bot.id, one.id].sort());

  store.removeMember(user.id);
  expect(store.session(login.digest)).toBeUndefined();
  send(two, "They left");
  store.grant(user, [login]);
  expect(store.session(login.digest)?.member).toBe(user.id);
  expect(store.member(user.id).removed).toBeUndefined();
  expect(store.channel(channel, user.id).unread).toBe(0);
});

test("A renamed channel still answers to its old link and address until another channel takes the name", () => {
  const { store, one, channel } = workspace();
  const mail = { id: "mail", name: "Pat", email: "pat@example.org" };
  store.grant(mail, []);
  const old = store.channel(channel, one.id).name;
  store.editChannel(channel, { name: "trip" });
  const found = (name: string) => channelForPath(name, store.state(one.id).channels, store.members())?.id;
  expect([found("trip"), found(old)]).toEqual([channel, channel]);
  expect(store.mailChannel(mail.id, mail.email, old)).toBe(channel);
  const next = store.createChannel(old, "");
  expect([found("trip"), found(old)]).toEqual([channel, next]);
  expect(store.mailChannel(mail.id, mail.email, old)).toBe(next);
  expect(() => store.editChannel(channel, { name: old })).toThrow("already exists");
});

test("Deleting a channel takes its messages, pages and agent routing with it, but never the last channel", () => {
  const { store, one, bot, queue, channel, send, claim } = workspace();
  expect(() => store.deleteChannel(channel, one.id)).toThrow("at least one channel");
  const kept = store.createChannel("kept", "");
  queue.settings(one.id, bot.id, { ...defaultRules, channels: { [channel]: ["human"], [kept]: ["human"] } }, endpoint);
  send(one, "@guide look", { files: [{ key: "photo", name: "tips.png", type: "image/png", size: 123 }] });
  store.publish(bot, { title: "Trip", channel, key: "page" });
  store.deleteChannel(channel, one.id);
  const state = store.state(one.id);
  expect(state.channels.map(c => c.id)).toEqual([kept]);
  expect([state.artifacts, state.progress, queue.due()]).toEqual([[], [], []]);
  expect(queue.list(one.id)[0].channels).toEqual({ [kept]: ["human"] });
  const next = send(one, "hello", { channel: kept });
  expect(claim(bot, kept)?.through).toBe(next.seq);
});

test("A participant’s opt-out discards earlier audio and survives recorder changes until everyone leaves", () => {
  const { store, channel, one, two } = workspace();
  const calls = new Huddles(store);
  const a = { member: one.id, peer: "a", muted: false };
  const b = { member: two.id, peer: "b", muted: true };
  const roster = (...people: Participant[]) => calls.reconcile(new Map([[channel, people]]))[channel];
  const start = roster(a, b);
  const clip = { key: "part", type: "audio/webm", size: 0 };
  const audio = new Uint8Array([1, 2]).buffer;
  expect(calls.append(channel, b.peer, clip, audio)).toBe(false);
  expect(calls.append(channel, a.peer, clip, audio)).toBe(true);
  expect(roster(b).recorder).toBe(b.peer);
  calls.stopSaving(channel, one.id);
  expect(roster(b, a)).toMatchObject({ recorder: null, saving: false, stoppedBy: one.id });
  expect(calls.append(channel, b.peer, clip, audio)).toBe(false);
  expect(store.sql("SELECT 1 FROM huddle_audio")).toHaveLength(0);
  calls.reconcile(new Map());
  expect(calls.pending()).toBeUndefined();
  const next = roster(a);
  expect(next.id).not.toBe(start.id);
  expect(next.recorder).toBe(a.peer);
  expect(next.stoppedBy).toBeUndefined();
});

test("Recorder failure preserves earlier clips and lets another participant take over", () => {
  const { store, channel, one, two } = workspace();
  const calls = new Huddles(store);
  const a = { member: one.id, peer: "a", muted: false };
  const b = { member: two.id, peer: "b", muted: false };
  const roster = new Map([[channel, [a, b]]]);
  const start = calls.reconcile(roster)[channel];
  const clip = { key: "part", type: "audio/webm", size: 0 };
  const audio = new Uint8Array([1, 2]).buffer;
  expect(calls.append(channel, a.peer, clip, audio)).toBe(true);
  const failed = new Set([a.peer]);
  expect(calls.reconcile(roster, failed)[channel].recorder).toBe(b.peer);
  expect(calls.append(channel, a.peer, clip, audio)).toBe(false);
  failed.add(b.peer);
  expect(calls.reconcile(roster, failed)[channel]).toMatchObject({ saving: true, recorder: null });
  calls.reconcile(new Map());
  expect(calls.pending()?.id).toBe(start.id);
  expect(store.sql("SELECT length(data) AS bytes FROM huddle_audio")).toEqual([{ bytes: 2 }]);
});

test("A brief disconnect keeps the same huddle and its recording opt-out even when everyone drops", () => {
  const { store, channel, one } = workspace();
  const calls = new Huddles(store);
  const roster = new Map([[channel, [{ member: one.id, peer: "before", muted: true }]]]);
  const { id } = calls.reconcile(roster)[channel];
  calls.stopSaving(channel, one.id);
  expect(calls.reconcile(new Map(), new Set(), channel)).toEqual({});
  expect(calls.pending()).toBeUndefined();
  expect(calls.resume(channel, id)).toBe(true);
  roster.get(channel)![0].peer = "after";
  expect(calls.reconcile(roster)[channel]).toMatchObject({ id, saving: false, recorder: null, stoppedBy: one.id });
  calls.reconcile(new Map());
  expect(calls.resume(channel, id)).toBe(false);
});

test("An expired or superseded huddle cannot be resumed and its recording is ready to publish", () => {
  const { store, channel, one, tomorrow } = workspace();
  const calls = new Huddles(store);
  const roster = new Map([[channel, [{ member: one.id, peer: "a", muted: false }]]]);
  const { id } = calls.reconcile(roster)[channel];
  calls.reconcile(new Map(), new Set(), channel);
  expect(calls.pending()).toBeUndefined();
  const next = calls.reconcile(roster)[channel];
  expect(next.id).not.toBe(id);
  expect(calls.resume(channel, id)).toBe(false);
  expect(calls.pending()?.id).toBe(id);
  calls.reconcile(new Map(), new Set(), channel);
  tomorrow();
  expect(calls.resume(channel, next.id)).toBe(false);
});

test("Threads are one level deep, stay out of top-level history, and keep parent summaries in sync across replays", () => {
  const { store, one, two, bot, channel, send } = workspace();
  const root = send(one, "Let’s plan the trip");
  const other = send(two, "Sounds good");
  const first = send(two, "Tokyo first?", { thread: root.seq });
  const second = send(bot, "Four nights in Tokyo works well.", { thread: root.seq, reply: first.seq });

  // Replies cannot start sub-threads or reference messages outside their thread.
  expect(() => send(one, "Nested", { thread: first.seq })).toThrow("one level deep");
  expect(() => send(one, "Cross-thread", { thread: root.seq, reply: other.seq })).toThrow("same thread");

  // Top-level history omits thread replies and carries the root summary.
  const top = store.topHistory(channel);
  expect(top.map(m => m.seq)).toEqual([root.seq, other.seq]);
  expect(top[0].threadSummary).toEqual({
    count: 2,
    lastAt: second.at,
    lastSeq: second.seq,
    authors: [bot.id, two.id],
  });
  expect(store.threadHistory(channel, root.seq).map(m => m.seq)).toEqual([first.seq, second.seq]);

  // Delta sync includes updated root summaries when thread replies arrive or are deleted.
  const since = store.seq();
  const third = send(one, "Adding Kyoto too", { thread: root.seq });
  const delta = store.snapshot(one.id, since);
  expect(delta.reset).toBe(false);
  expect(delta.messages.find(m => m.seq === third.seq)?.thread).toBe(root.seq);
  expect(delta.messages.find(m => m.seq === root.seq)?.threadSummary?.count).toBe(3);

  // Deleting a parent with live replies keeps its summary; deleting an empty parent blocks starting a thread.
  store.edit(one.id, root.seq, null);
  expect(store.message(root.seq)).toMatchObject({ deleted: true, threadSummary: { count: 3 } });
  store.edit(two.id, other.seq, null);
  expect(() => send(one, "Too late", { thread: other.seq })).toThrow("removed");

  // Deleting every reply of a deleted parent also blocks resurrecting the thread via `reply` alone.
  store.edit(two.id, first.seq, null);
  store.edit(bot.id, second.seq, null);
  store.edit(one.id, third.seq, null);
  expect(() => send(bot, "Late answer", { reply: third.seq })).toThrow("removed");
});

test("Threads on an agent message wake that agent on any human reply; human-started threads require an explicit mention", () => {
  const { store, one, two, bot, other, queue, channel, send } = workspace();
  queue.connect(bot.id, endpoint, "secret");
  queue.connect(other.id, endpoint, "secret2");

  // Starting a thread on an agent's message wakes that agent without an @mention and includes the older root.
  const agentMsg = send(bot, "Here is the itinerary.");
  const prior = send(one, "Nice");
  expect(queue.webhook(bot.id, channel)).toBeNull();
  const followup = send(one, "Can we add a stop in Hakone?", { thread: agentMsg.seq });
  const job = queue.webhook(bot.id, channel)!;
  expect(job.wake.requests).toEqual([followup.seq]);
  expect(job.wake.messages.map(m => m.seq)).toContain(agentMsg.seq);
  expect(job.wake.messages.find(m => m.seq === followup.seq)?.thread).toBe(agentMsg.seq);
  expect(store.state(one.id).progress).toMatchObject([{ agent: bot.id, reply: followup.seq, thread: agentMsg.seq }]);
  queue.finish(bot.id, channel, job.wake.through, endpoint, null);
  expect(store.message(followup.seq).reactions).toEqual({});

  // Answering a threaded request inherits the thread even if thread is omitted, and closes progress.
  const answer = send(bot, "Added Hakone on day 4.", { reply: followup.seq });
  expect(answer.thread).toBe(agentMsg.seq);
  expect(store.state(one.id).progress).toEqual([]);

  // Referencing a human with @mention in an agent's thread still wakes that agent.
  const refHuman = send(one, "See @kim note too and factor it in", { thread: agentMsg.seq });
  const refJob = queue.webhook(bot.id, channel)!;
  expect(refJob.wake.requests).toEqual([refHuman.seq]);
  queue.finish(bot.id, channel, refJob.wake.through, endpoint, null);

  // Mentioning another agent inside bot's thread wakes both bot (thread root) and scout (mentioned);
  // scout's agent reply does not wake bot.
  const askOtherInBotThread = send(one, "@scout Double check the Hakone train", { thread: agentMsg.seq });
  const botJob2 = queue.webhook(bot.id, channel)!;
  expect(botJob2.wake.requests).toEqual([askOtherInBotThread.seq]);
  queue.finish(bot.id, channel, botJob2.wake.through, endpoint, null);
  const otherInBotJob = queue.webhook(other.id, channel)!;
  expect(otherInBotJob.wake.requests).toEqual([askOtherInBotThread.seq]);
  queue.finish(other.id, channel, otherInBotJob.wake.through, endpoint, null);
  send(other, "Confirmed the Romancecar schedule.", { thread: agentMsg.seq, reply: askOtherInBotThread.seq });
  expect(queue.webhook(bot.id, channel)).toBeNull();

  // On a human-started thread, agents work like top-level comments: only explicit mentions wake them.
  const humanRoot = send(one, "Picking hotels");
  const ask = send(one, "@scout Find ryokans in Hakone", { thread: humanRoot.seq });
  const scoutJob1 = queue.webhook(other.id, channel)!;
  expect(scoutJob1.wake.requests).toEqual([ask.seq]);
  queue.finish(other.id, channel, scoutJob1.wake.through, endpoint, null);
  send(other, "Found two ryokans.", { thread: humanRoot.seq, reply: ask.seq });

  const follow = send(two, "Can you check breakfast availability?", { thread: humanRoot.seq });
  expect(queue.webhook(other.id, channel)).toBeNull();
  expect(follow.thread).toBe(humanRoot.seq);
  expect(prior.thread).toBeUndefined();
});

test("A second edit of a previously edited message does not leak future text into an earlier pending batch", () => {
  const { store, one, bot, queue, channel, send, claim } = workspace();
  const note = send(one, "v1");
  store.edit(one.id, note.seq, "v2");
  const ask = send(one, "@guide check note");
  store.edit(one.id, note.seq, "v3 @guide");
  const first = claim(bot)!;
  expect(first.through).toBe(ask.seq);
  expect(first.messages.find(m => m.seq === note.seq)?.text).toBe("v2");
  queue.ack(bot.id, channel, first.through);
  const second = claim(bot)!;
  expect(second.edit).toBe(note.seq);
  expect(second.messages.find(m => m.seq === note.seq)?.text).toBe("v3 @guide");
});

test("Deleted messages do not consume wake history slots", () => {
  const { store, one, bot, send, claim } = workspace();
  const removed = send(one, "noise");
  store.edit(one.id, removed.seq, null);
  const ask = send(one, "@guide real question");
  const batch = claim(bot)!;
  expect(batch.messages.map(m => m.seq)).toEqual([ask.seq]);
});
