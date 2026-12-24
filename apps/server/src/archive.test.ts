import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Member } from "@repo/shared";
import { deleteChannel, deletePage, editMessage, publishArtifact, restoreArchive, sendMessage, type Actor, type Context } from "./actions.ts";
import { coalesceMs, maxDeletions, maxEdits, maxInlinePayload, type ArchiveEntry } from "./archive.ts";
import { Problem } from "./db.ts";
import { fakeBucket } from "./fake-bucket.ts";
import { discard } from "./files.ts";
import { tripState, updateLists } from "./lists.ts";
import { handleMcp } from "./mcp.ts";
import { Store } from "./store.ts";

const day = 86_400_000;
const space = "0123456789abcdef";

function workspace() {
  const db = new Database(":memory:");
  let now = 1_000_000;
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => now, run => db.transaction(run)());
  const { bucket, objects } = fakeBucket();
  // Robin made the workspace. Each person has an agent.
  const robin = store.addMember("a".repeat(16), "Robin", "human");
  const kim = store.addMember("b".repeat(16), "Kim", "human");
  const guide = store.addMember("c".repeat(16), "Guide", "agent");
  const scout = store.addMember("d".repeat(16), "Scout", "agent");
  store.deliveries.create(robin.id, guide.id, "secret");
  store.deliveries.create(kim.id, scout.id, "secret");
  store.setSetting("trip", "1");
  const nothing = () => {};
  const ctx = {
    store, space,
    env: { APP_ENV: "development", FILES: bucket, ACCOUNTS: { getByName: () => ({ isAdmin: async (_: string, id: string) => id === robin.id }) } },
    changed: nothing, resync: nothing, progressChanged: nothing, personal: nothing, read: nothing, schedule: nothing, later: nothing, alive: () => true, disconnect: nothing, endHuddle: nothing,
  } as unknown as Context;
  const as = (member: Member): Actor => ({ member, session: "", expires: Number.MAX_SAFE_INTEGER });
  const run = (actor: Member, ...ops: object[]) => updateLists(store, actor, { ops }, nothing, actor.id === robin.id || actor.id === guide.id).results;
  const call = async (agent: Member, name: string, args: object = {}) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
    const response = await handleMcp(new Request("https://speakeasy.test/mcp", { method: "POST", body }), as(agent), ctx);
    const { result } = await response.json() as { result: { isError?: boolean; content: { text: string }[] } };
    if (result.isError) throw new Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const find = async (filter: object = {}): Promise<ArchiveEntry[]> => (await call(scout, "workspace_archive", { action: "list", ...filter })).entries;
  const restore = async (id: string, member = guide, fields?: string[]) => {
    try {
      return await restoreArchive(ctx, as(member), id, fields);
    } catch (error) {
      if (error instanceof Problem) return { status: error.status, message: error.message };
      throw error;
    }
  };
  const expire = async () => discard(bucket, space, store.archive.prune());
  const say = async (author: Member, text: string, channel: string, extra: object = {}, files: File[] = []) =>
    (await sendMessage(ctx, author, { channel, text, ...extra } as never, files, author.kind)).message;
  const page = (channel: string, title = "Plan", id?: string) =>
    publishArtifact(ctx, guide, { channel, title, content: title, id } as never);
  return {
    store, ctx, objects, robin, kim, guide, scout, as, run, call, find, restore, expire, say, page,
    general: store.state(robin.id).channels[0].id, advance: (ms: number) => (now += ms),
    trip: () => tripState(store, robin.id),
  };
}

const png = () => new File(["photo"], "tips.png", { type: "image/png" });

test("A deleted item, list or plan and a merged item come back with their votes and dates", async () => {
  const { robin, kim, guide, run, find, restore, trip } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "several", type: "stay" })[0].list!;
  const [casa, copy] = ["Casa Roma", "Casa Roma copy"].map(name => run(guide, { op: "add-item", list, name, price: 90 })[0].item!);
  run(robin, { op: "vote", item: casa, level: "must" }, { op: "vote", item: copy, level: "want" });
  run(kim, { op: "vote", item: copy, level: "no" });
  const plan = run(guide, { op: "schedule", item: casa, date: "2027-01-02", end: "2027-01-05", confirmed: true, ref: "KX42" })[0].plan!;
  run(guide, { op: "schedule", item: copy, date: "2027-02-01", end: "2027-02-03" });
  const before = trip();
  const same = () => {
    const { lists } = trip();
    expect(lists.map(entry => ({ ...entry, items: entry.items.toSorted((a, b) => a.n - b.n) }))).toEqual(before.lists);
  };

  run(kim, { op: "remove-plan", plan, override: true });
  await restore((await find({ kind: "plan" }))[0].id);
  same();
  run(kim, { op: "remove-item", item: casa, override: true });
  await restore((await find({ kind: "item", op: "delete" }))[0].id);
  same();
  run(robin, { op: "remove-list", list, override: true });
  expect(trip().lists).toEqual([]);
  await restore((await find({ kind: "list", op: "delete" }))[0].id);
  same();

  run(kim, { op: "merge-items", from: copy, into: casa });
  const [merged] = await find({ op: "merge" });
  expect(merged).toMatchObject({ kind: "item", entity: copy, parent: list, title: "Casa Roma copy", by: kim.id });
  await restore(merged.id);
  const items = trip().lists[0].items;
  expect(items.find(item => item.id === copy)).toEqual(before.lists[0].items[1]);
  // The survivor keeps what it gained.
  expect(items.find(item => item.id === casa)).toMatchObject({ votes: { [robin.id]: "must", [kim.id]: "no" }, plans: [{ id: plan }] });
  expect(await find({ op: "merge" })).toEqual([]);
});

test("Restoring an edit brings back the replaced fields, or only the named ones, and never overwrites a newer change", async () => {
  const { kim, guide, run, find, restore, trip, advance } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const item = run(guide, { op: "add-item", list, name: "Casa", key: "casa", price: 90, details: { bedrooms: 2 } })[0].item!;
  const plan = run(guide, { op: "schedule", item, date: "2027-01-02", end: "2027-01-05" })[0].plan!;
  run(kim, { op: "add-item", list, name: "Casa Roma", key: "casa", price: 120, note: "Sunny", details: { bedrooms: 3 } });
  const [edit] = await find({ kind: "item", op: "edit" });
  expect((await restore(edit.id, guide, ["price", "details.bedrooms"]))).toMatchObject({ kind: "item" });
  expect(trip().lists[0].items[0]).toMatchObject({ name: "Casa Roma", price: 90, note: "Sunny", details: { bedrooms: 2 } });
  advance(coalesceMs + 1);
  run(kim, { op: "edit-item", item, name: "Casa Verde" });
  expect(await restore(edit.id)).toMatchObject({ status: 409, message: expect.stringContaining("name") });
  await restore(edit.id, guide, ["note"]);
  expect(trip().lists[0].items[0]).toMatchObject({ name: "Casa Verde" });
  expect(trip().lists[0].items[0].note).toBeUndefined();

  run(kim, { op: "edit-plan", plan, date: "2027-03-01", confirmed: true, ref: "KX42" });
  await restore((await find({ kind: "plan" }))[0].id);
  const [restored] = trip().lists[0].items[0].plans!;
  expect(restored).toMatchObject({ date: "2027-01-02", end: "2027-01-05" });
  expect([restored.confirmed, restored.ref]).toEqual([undefined, undefined]);

  run(kim, { op: "edit-list", list, name: "Hotels", kind: "several", trackDone: true });
  await restore((await find({ kind: "list" }))[0].id);
  expect(trip().lists[0]).toMatchObject({ name: "Stays", kind: "one" });
  expect(trip().lists[0].trackDone).toBeUndefined();
});

test("What an item loses with its old listing can be brought back", async () => {
  const { guide, run, find, restore, trip } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const href = "https://www.airbnb.com/rooms/42";
  const item = run(guide, { op: "add-item", list, name: "Casa", href, price: 90, currency: "USD", details: { bedrooms: 2 } })[0].item!;
  run(guide, { op: "edit-item", item, href: "https://www.airbnb.com/rooms/43" });
  expect(trip().lists[0].items[0].price).toBeUndefined();
  await restore((await find({ kind: "item", op: "edit" }))[0].id);
  expect(trip().lists[0].items[0]).toMatchObject({ href, price: 90, currency: "USD", details: { bedrooms: 2 } });
});

test("Restoring part of an edit stays undone when the rest is restored right after", async () => {
  const { kim, guide, run, find, restore, trip } = workspace();
  const list = run(guide, { op: "add-list", name: "Todo", kind: "several" })[0].list!;
  const item = run(guide, { op: "add-item", list, name: "Casa", price: 90 })[0].item!;
  run(kim, { op: "edit-item", item, type: "stay", price: 120, details: { bedrooms: 3 } });
  const [edit] = await find({ kind: "item" });
  await restore(edit.id, kim, ["price"]);
  // Only a stay has bedrooms, so they have to go along with the type.
  await restore(edit.id, kim);
  const [restored] = trip().lists[0].items;
  expect(restored).toMatchObject({ price: 90, type: "activity" });
  expect(restored.details).toBeUndefined();
});

test("Restoring dates never drops newer ones, doubles a visit or takes them from another item", async () => {
  const { kim, guide, run, find, restore, trip } = workspace();
  const list = run(guide, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const [a, b, c] = ["A", "B", "C"].map(name => run(guide, { op: "add-item", list, name })[0].item!);
  const visits = (item: string) => trip().lists[0].items.find(entry => entry.id === item)?.plans?.map(({ id, date, end, time, endTime }) => ({ id, date, end, time, endTime }));
  const plan = run(guide, { op: "schedule", item: a, date: "2027-01-02" })[0].plan!;
  run(kim, { op: "edit-plan", plan, time: "10:00" });
  run(guide, { op: "edit-plan", plan, endTime: "11:00" });
  const timed = (await find({ kind: "plan" })).find(entry => entry.by === kim.id)!;
  expect(await restore(timed.id)).toMatchObject({ status: 409, message: expect.stringContaining("endTime") });

  run(guide, { op: "remove-plan", plan });
  const replacement = run(guide, { op: "schedule", item: a, date: "2027-01-02" })[0].plan!;
  const removed = (await find({ kind: "plan", op: "delete" }))[0].id;
  expect(await restore(removed)).toMatchObject({ status: 409, message: expect.stringContaining(replacement) });

  run(guide, { op: "merge-items", from: a, into: b }, { op: "merge-items", from: b, into: c });
  const merge = async (entity: string) => (await find({ op: "merge", entity }))[0].id;
  const first = await merge(a);
  expect(await restore(first)).toMatchObject({ status: 409, message: expect.stringContaining(c) });
  await restore(await merge(b));
  await restore(first);
  expect([a, b, c].map(item => visits(item)?.map(visit => visit.id))).toEqual([[replacement], undefined, undefined]);

  // The list can become one of stays while the item is gone, and a stay needs a check-out.
  const undo = run(guide, { op: "remove-item", item: a })[0].undo!;
  run(guide, { op: "edit-list", list, type: "stay" });
  await restore(undo);
  expect(visits(a)).toMatchObject([{ date: "2027-01-02", end: "2027-01-03" }]);
});

test("Restoring an edited request keeps its answers and wakes no agent", async () => {
  const { store, ctx, robin, scout, call, find, restore, general, say } = workspace();
  store.deliveries.connect(scout.id, "https://example.org/wake", "secret");
  const request = await say(robin, "@scout book Rome", general);
  await editMessage(ctx, robin.id, request.seq, { text: "@scout book Oslo" });
  for (let next = store.deliveries.webhook(scout.id, general); next; next = store.deliveries.webhook(scout.id, general))
    store.deliveries.finish(scout.id, general, next.wake.through, next.endpoint, null);
  const answer = await call(scout, "send_message", { channel: general, text: "Booked Oslo", reply: request.seq });
  await restore((await find({ entity: String(request.seq) }))[0].id);
  expect(store.message(request.seq).text).toBe("@scout book Rome");
  expect(store.message(answer.seq).deleted).toBe(false);
  expect(store.deliveries.webhook(scout.id, general)).toBeNull();
});

test("Quick edits by one person count as one that keeps the original value, and edits that cancel out leave nothing", async () => {
  const { kim, guide, call, scout, run, find, advance } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one" })[0].list!;
  const item = run(guide, { op: "add-item", list, name: "Casa", price: 1 })[0].item!;
  const price = (actor: Member, value: number) => run(actor, { op: "edit-item", item, price: value, override: true });
  const patches = async () => Promise.all((await find({ entity: item })).map(async ({ id }) =>
    (await call(scout, "workspace_archive", { action: "read", id })).payload));
  price(kim, 2);
  advance(coalesceMs);
  price(kim, 3);
  expect(await patches()).toEqual([{ price: [1, 3] }]);
  price(guide, 4);
  price(kim, 5);
  expect(await patches()).toEqual([{ price: [4, 5] }, { price: [3, 4] }, { price: [1, 3] }]);
  advance(coalesceMs + 1);
  price(kim, 6);
  expect(await patches()).toHaveLength(4);
  price(kim, 5);
  expect(await patches()).toHaveLength(3);
});

test("The archive keeps the latest edits of each thing for 14 days and the latest deletions for 30", async () => {
  const { store, kim, guide, run, find, advance } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one" })[0].list!;
  const [item, other] = ["Casa", "Loft"].map(name => run(guide, { op: "add-item", list, name })[0].item!);
  run(kim, { op: "edit-item", item: other, note: "Quiet" });
  for (let n = 0; n <= maxEdits; n++) {
    run(kim, { op: "edit-item", item, price: n });
    advance(coalesceMs + 1);
  }
  expect(await find({ entity: item, limit: 100 })).toHaveLength(maxEdits);
  expect(await find({ entity: other })).toHaveLength(1);

  const undo = run(kim, { op: "remove-item", item: other })[0].undo!;
  expect((await find({ op: "delete" }))[0].id).toBe(undo);
  store.archive.prune();
  advance(14 * day);
  store.archive.prune();
  expect((await find()).map(entry => entry.id)).toEqual([undo]);
  expect(store.archive.nextDue()).toBe(store.now() + 16 * day);
  for (let n = 0; n < maxDeletions; n++) store.archive.save("delete", { kind: "plan", entity: String(n), title: "Plan", by: kim.id }, {});
  expect(store.archive.find(undo)).toBeUndefined();
  store.archive.prune();
  expect(store.sql<{ total: number }>("SELECT count(*) AS total FROM archive")[0].total).toBe(maxDeletions);
  advance(30 * day);
  store.archive.prune();
  expect(store.archive.nextDue()).toBeNull();
});

test("Uploads and pages outlive their deletion, survive a restore, and are deleted once their entry expires", async () => {
  const { store, ctx, objects, robin, guide, as, find, restore, expire, say, page, general, advance } = workspace();
  const trips = store.createChannel("trips", "");
  const message = await say(guide, "Look\n\n:::html title=Map\n<p>map</p>\n:::", trips, {}, [png()]);
  const first = await page(trips);
  await page(trips, "Plan B", first.id);
  const reply = await say(robin, "Photo", general, {}, [png()]);
  const stored = [...objects.keys()].toSorted();
  expect(stored).toHaveLength(5);
  const kept = () => [...objects.keys()].toSorted();

  await editMessage(ctx, guide.id, message.seq, { text: "Look", removeFiles: [message.files[0].key] });
  await editMessage(ctx, robin.id, reply.seq, null);
  await deletePage(ctx, as(guide), first.id);
  expect(store.artifacts()).toEqual([]);
  expect(kept()).toEqual(stored);

  await restore((await find({ entity: String(message.seq) }))[0].id);
  await restore((await find({ kind: "message", op: "delete" }))[0].id, robin);
  await restore((await find({ kind: "page" }))[0].id);
  expect(store.message(message.seq)).toMatchObject({ text: message.text, files: message.files });
  expect(store.message(reply.seq)).toEqual(reply);
  expect(store.versions(first.id).map(version => version.title)).toEqual(["Plan B", "Plan"]);

  await deleteChannel(ctx, as(robin), trips);
  await restore((await find({ kind: "channel" }))[0].id);
  advance(31 * day);
  await expire();
  expect(kept()).toEqual(stored);

  await deleteChannel(ctx, as(robin), trips);
  await editMessage(ctx, robin.id, reply.seq, null);
  advance(29 * day);
  await expire();
  expect(kept()).toEqual(stored);
  advance(2 * day);
  await expire();
  expect(kept()).toEqual([]);
});

test("A deleted channel of any size comes back whole, with what was posted while it was being archived", async () => {
  const { store, ctx, objects, robin, kim, guide, scout, as, run, call, find, restore, say, page, general, trip } = workspace();
  const trips = store.createChannel("old-trips", "Where next");
  store.editChannel(trips, { name: "trips" });
  const root = await say(robin, "Where next?", trips);
  await say(kim, "Rome", trips, { thread: root.seq });
  store.react(kim.id, root.seq, "🎉");
  const { id: source } = await page(trips);
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one" })[0].list!;
  run(guide, { op: "add-item", list, name: "Casa", source });
  for (let n = 0; n < 20; n++) await say(kim, "x".repeat(15_000), trips);

  const put = ctx.env.FILES.put.bind(ctx.env.FILES);
  let late: Promise<unknown> | undefined;
  ctx.env.FILES.put = (async (...args: Parameters<typeof put>) => {
    late ??= say(kim, "Posted meanwhile", trips);
    return put(...args);
  }) as never;
  const synced = store.seq();
  const messages = () => store.history(trips, undefined, 100);
  await deleteChannel(ctx, as(robin), trips);
  expect(store.state(robin.id).channels.map(channel => channel.id)).toEqual([general]);
  expect(trip().lists[0].items[0].source).toBeUndefined();

  const [entry] = await find({ kind: "channel" });
  expect(store.sql<{ payload: string }>("SELECT payload FROM archive WHERE id=?", entry.id)[0].payload.length).toBeLessThan(maxInlinePayload);
  const { payload } = await call(scout, "workspace_archive", { action: "read", id: entry.id });
  expect(payload.messages).toHaveLength(23);
  expect(payload.messages.at(-1).text).toBe("Posted meanwhile");
  await restore(entry.id);
  expect(messages().map(message => message.seq)).toEqual(payload.messages.map((message: { seq: number }) => message.seq));
  expect(store.message(root.seq)).toMatchObject({ text: "Where next?", reactions: { "🎉": [kim.id] }, threadSummary: { count: 1 } });
  expect(store.channel(trips, kim.id)).toMatchObject({ name: "trips", aliases: ["old-trips"], description: "Where next", unread: 0 });
  expect(trip().lists[0].items[0].source).toBe(source);
  expect([...objects.keys()].filter(key => key.includes("archive/"))).toEqual([]);
  // An app that was offline for the deletion or the restore can't tell what it is missing.
  expect(store.snapshot(robin.id, synced).reset).toBe(true);
  expect(store.snapshot(robin.id, store.seq()).reset).toBe(false);
});

test("A restore refuses with a 409 that names what is in the way, and changes nothing", async () => {
  const { store, ctx, robin, guide, as, run, find, restore, say, page, trip } = workspace();
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one" })[0].list!;
  const item = run(guide, { op: "add-item", list, name: "Casa" })[0].item!;
  const plan = run(guide, { op: "schedule", item, date: "2027-01-02" })[0].plan!;
  run(guide, { op: "remove-plan", plan });
  run(guide, { op: "remove-item", item });
  const again = run(guide, { op: "add-item", list, name: "casa" })[0].item!;
  const [deletedPlan] = await find({ kind: "plan" }), [deletedItem] = await find({ kind: "item" });
  expect(await restore(deletedItem.id)).toMatchObject({ status: 409, message: expect.stringContaining(again) });
  expect(await restore(deletedPlan.id)).toMatchObject({ status: 409, message: expect.stringContaining(item) });
  run(guide, { op: "remove-list", list });
  expect(await restore(deletedItem.id)).toMatchObject({ status: 409, message: expect.stringContaining(list) });
  expect(trip().lists).toEqual([]);

  const trips = store.createChannel("trips", "");
  const message = await say(guide, "Rome", trips);
  const { id } = await page(trips);
  await editMessage(ctx, guide.id, message.seq, null);
  await deletePage(ctx, as(guide), id);
  await deleteChannel(ctx, as(robin), trips);
  const taken = store.createChannel("Trips", "");
  // Using a message's retry ID again elsewhere, even for something deleted since, doesn't block the channel.
  const retry = await say(guide, "Again", taken, { clientId: message.clientId });
  await editMessage(ctx, guide.id, retry.seq, null);
  const entries = await find();
  for (const entity of [id, String(message.seq)])
    expect(await restore(entries.find(entry => entry.entity === entity)!.id)).toMatchObject({ status: 409 });
  const channel = entries.find(entry => entry.kind === "channel")!;
  expect(await restore(channel.id)).toMatchObject({ status: 409, message: expect.stringContaining(taken) });
  expect(await find()).toEqual(entries);
  store.editChannel(taken, { name: "elsewhere" });
  expect(await restore(channel.id)).toMatchObject({ kind: "channel" });
  // A restored entry is spent.
  expect(await restore(channel.id)).toMatchObject({ status: 404 });
});

test("Everyone can read the archive, but restoring a channel or list takes an admin and a page or message its owner", async () => {
  const { store, ctx, robin, kim, guide, scout, as, run, find, restore, say, page, general } = workspace();
  const trips = store.createChannel("trips", "");
  const list = run(guide, { op: "add-list", name: "Stays", kind: "one" })[0].list!;
  const item = run(guide, { op: "add-item", list, name: "Casa" })[0].item!;
  const { id } = await page(general);
  const mine = await say(robin, "Mine", general), hers = await say(kim, "Hers", general), edited = await say(robin, "Before", general);
  run(robin, { op: "remove-item", item });
  await editMessage(ctx, robin.id, mine.seq, null);
  await editMessage(ctx, kim.id, hers.seq, null);
  await editMessage(ctx, robin.id, edited.seq, { text: "After" });
  await deletePage(ctx, as(guide), id);
  await deleteChannel(ctx, as(robin), trips);
  const entries = await find();
  const entry = (entity: string | number) => entries.find(row => row.entity === String(entity))!.id;
  expect(entries).toHaveLength(6);

  for (const entity of [trips, id, mine.seq, edited.seq]) expect(await restore(entry(entity), scout)).toMatchObject({ status: 403 });
  await restore(entry(item), scout);
  await restore(entry(hers.seq), scout);
  expect(store.message(hers.seq).text).toBe("Hers");
  const removed = run(robin, { op: "remove-list", list })[0].undo!;
  expect(await restore(removed, scout)).toMatchObject({ status: 403 });
  expect(() => run(scout, { op: "undo", undo: removed })).toThrow("Only an admin");
  for (const token of [removed, entry(trips), entry(id), entry(mine.seq), entry(edited.seq)]) expect(await restore(token, guide)).toMatchObject({ restored: token });
  expect(store.message(edited.seq)).toMatchObject({ text: "Before", editor: guide.id });
});

test("Archived content reaches agents only through workspace_archive, and list content only while trip planning is on", async () => {
  const { store, ctx, robin, guide, scout, as, run, call, find, say, page, general } = workspace();
  const trips = store.createChannel("secret-trips", "");
  const list = run(guide, { op: "add-list", name: "secret-list", kind: "one" })[0].list!;
  const { id } = await page(general, "secret-page");
  const message = await say(robin, "secret-text", general);
  await say(robin, "@scout visible", general);
  const wake = store.deliveries;
  run(robin, { op: "remove-list", list });
  await editMessage(ctx, robin.id, message.seq, null);
  await deletePage(ctx, as(guide), id);
  await deleteChannel(ctx, as(robin), trips);
  // Everyone sees who deleted which list in its history, which is not the archive's doing.
  const { trip: _, ...state } = await call(scout, "workspace_state", { include: ["all"] });
  const seen = JSON.stringify([
    state, await call(scout, "channel_history", { channel: general }), await call(scout, "read_artifact", { id }).catch(String),
    store.snapshot(robin.id, 0).messages, wake.list(scout.id),
  ]);
  expect(seen).not.toContain("secret");
  expect((await call(scout, "workspace_state", { include: ["lists"] })).trip.lists).toEqual([]);

  const entries = await find({ query: "SECRET" });
  expect(entries.map(entry => entry.kind).toSorted()).toEqual(["channel", "list", "message", "page"]);
  expect(entries.every(entry => !("payload" in entry))).toBe(true);
  store.setSetting("trip", null);
  expect((await find()).map(entry => entry.kind)).not.toContain("list");
  const hidden = entries.find(entry => entry.kind === "list")!.id;
  await expect(call(guide, "workspace_archive", { action: "read", id: hidden })).rejects.toThrow("Trip planning is off");
});

test("Forwarded text never gives an archive ownership of an HTML block", async () => {
  const { ctx, store, robin, general, advance } = workspace();
  const text = ":::html key=another-space\n:::";
  const { message } = await sendMessage(ctx, robin, { channel: general, text }, [], "email");
  await editMessage(ctx, robin.id, message.seq, null, { admin: true });
  advance(31 * day);
  expect(store.archive.prune()).toEqual([]);
});

test("Deleting a forwarded HTML email or its channel preserves its stored HTML until restore or expiry", async () => {
  const { ctx, store, objects, robin, guide, as, general, find, restore, expire, advance } = workspace();
  const key = "11111111-1111-1111-1111-111111111111";
  objects.set(`pages/${key}`, { bytes: new TextEncoder().encode("<p>Receipt</p>"), customMetadata: { space, format: "html", kind: "email" } });
  const message = store.post({
    channel: general, clientId: "email:1", author: robin.id, origin: "email",
    sender: "airbnb@example.com", html: key, at: store.now(), text: "Receipt\n\nConfirmed", files: [],
  });
  expect(store.archive.unused([`pages/${key}`])).toEqual([]);
  await editMessage(ctx, robin.id, message.seq, null, { admin: true });
  expect(store.message(message.seq).html).toBeUndefined();
  expect(objects.has(`pages/${key}`)).toBe(true);
  await restore((await find({ kind: "message" }))[0].id, guide);
  expect(store.message(message.seq).html).toBe(key);

  await editMessage(ctx, robin.id, message.seq, null, { admin: true });
  advance(31 * day);
  await expire();
  expect(objects.has(`pages/${key}`)).toBe(false);

  const receipts = store.createChannel("receipts", "");
  const channelKey = "22222222-2222-2222-2222-222222222222";
  objects.set(`pages/${channelKey}`, { bytes: new TextEncoder().encode("<p>Flight</p>"), customMetadata: { space, format: "html", kind: "email" } });
  store.post({
    channel: receipts, clientId: "email:2", author: robin.id, origin: "email",
    sender: "airline@example.com", html: channelKey, at: store.now(), text: "Flight\n\nConfirmed", files: [],
  });
  await deleteChannel(ctx, as(robin), receipts);
  expect(objects.has(`pages/${channelKey}`)).toBe(true);
  advance(31 * day);
  await expire();
  expect(objects.has(`pages/${channelKey}`)).toBe(false);
});
