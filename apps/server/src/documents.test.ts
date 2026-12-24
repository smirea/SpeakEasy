import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { newItems, parseDoc, savedItems, viewPoll, type Member } from "@repo/shared";
import { editArtifact, editMessage, publishArtifact, sendMessage, type Context } from "./actions.ts";
import { copyPhotos, editText, fillItems, nextLookup, photosWaiting, withHtml } from "./documents.ts";
import { fakeBucket } from "./fake-bucket.ts";
import { dueItems, fill, knownItem, suggest, tripState, updateLists } from "./lists.ts";
import { lookup, pickPlace, readRoom } from "./lookup.ts";
import { Store } from "./store.ts";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function workspace() {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000, run => db.transaction(run)());
  const { bucket, objects } = fakeBucket();
  const kim = store.addMember("kim", "Kim", "human"), bot = store.addMember("bot", "Guide", "agent");
  store.setSetting("trip", "1");
  const nothing = () => {};
  const ctx = {
    store, env: { APP_ENV: "development", FILES: bucket }, space: "space", alive: () => true,
    changed: nothing, progressChanged: nothing, personal: nothing, read: nothing, schedule: nothing, later: nothing,
  } as unknown as Context;
  const channel = store.state(kim.id).channels[0].id;
  let n = 0;
  const say = (author: Member, text: string) => sendMessage(ctx, author, { channel, text, clientId: `c${++n}` } as never, [], author.kind as never);
  const run = (...ops: object[]) => updateLists(store, bot, { ops }, nothing).results;
  return { store, ctx, objects, kim, bot, channel, say, run, trip: () => tripState(store, kim.id) };
}

test("A link in a block becomes a suggestion once, which nobody is told about until someone votes for it", async () => {
  const { store, kim, say, run, trip } = workspace();
  globalThis.fetch = (async () => new Response("<title>Casa Azul</title>", { headers: { "Content-Type": "text/html" } })) as never;
  const list = run({ op: "add-list", name: "Things", kind: "several", type: "activity" })[0].list!;
  const block = `:::items strip list=${list}\n- [Casa Azul](https://example.org/azul) — book early\n:::`;
  const bot = store.member("bot");
  const [first, again] = [await say(bot, block), await say(bot, block)];
  const id = /\?item=(\w+)/.exec(first.message.text)![1];
  expect(again.message.text).toBe(first.message.text);
  expect(first.receipt[0]).toContain(id);
  const [things] = trip().lists;
  expect(things.items.map(item => item.id)).toEqual([id]);
  expect(savedItems(things)).toEqual([]);
  expect(newItems(trip(), kim.id)).toEqual([]);
  updateLists(store, kim, { ops: [{ op: "vote", item: id, level: "want" }] }, () => {});
  expect(savedItems(trip().lists[0]).map(item => item.id)).toEqual([id]);
});

test("An agent’s broken block saves nothing at all, and what a person types is always saved", async () => {
  const { store, objects, kim, bot, say } = workspace();
  const broken = ":::html\n<p>Hi</p>\n:::\n\n:::items rows\n- [Gone](?item=0123456789abcdef)\n:::";
  await expect(say(bot, broken)).rejects.toThrow("Not saved.");
  expect([objects.size, store.history(store.state(kim.id).channels[0].id).length]).toEqual([0, 0]);
  expect((await say(kim, ":::poll one\nJust typing")).message.text).toBe(":::poll one\nJust typing");
});

test("Editing a message keeps the votes in its poll, and a poll for one keeps one vote each", async () => {
  const { store, ctx, kim, bot, say } = workspace();
  const { message } = await say(bot, ":::poll one\nWhen?\n- Friday\n- Sunday\n:::");
  const id = /id=(\w+)/.exec(message.text)![1];
  store.votePoll(kim.id, id, "Friday", true);
  store.votePoll(kim.id, id, "Sunday", true);
  const { message: edited } = await editMessage(ctx, bot.id, message.seq, { text: message.text.replace("- Friday", "- Friday\n- Saturday") });
  expect(edited.text).toContain(`id=${id}`);
  expect(store.polls()).toEqual({ [id]: { Sunday: [kim.id] } });
});

test("A place is only taken when its name proves it, since the wrong one is worse than none", () => {
  const place = (text: string, latitude = 19.4, longitude = -99.1) => ({ displayName: { text }, location: { latitude, longitude } });
  const near = { lat: 19.4, lng: -99.1 };
  const pick = (name: string, ...places: object[]) => (pickPlace(places as never, { name, near }) as ReturnType<typeof place> | undefined)?.displayName.text;
  expect(pick("Ramiro", place("Restaurante Ramiro"))).toBe("Restaurante Ramiro");
  expect(pick("No such spot xyzzy", place("El Spot"))).toBeUndefined();
  // The same name in another country.
  expect(pick("Ramiro", place("Ramiro", 40.4, -3.7))).toBeUndefined();
});

test("Poll choices named after object properties count only actual votes", async () => {
  const { store, kim, bot, say } = workspace();
  const { message } = await say(bot, ":::poll one\nWhat role?\n- constructor\n- designer\n:::");
  const [poll] = parseDoc(message.text).parts;
  if (poll.kind !== "poll" || !poll.id) throw new Error();
  expect(viewPoll(poll, {}, kim.id).voters).toBe(0);
  store.votePoll(kim.id, poll.id, "constructor", true);
  expect(viewPoll(poll, store.state(kim.id).polls, kim.id).choices[0].members).toEqual([kim.id]);
});

test("A live cover survives cleanup even when it is absent from the gallery", () => {
  const { store, run } = workspace();
  const key = crypto.randomUUID();
  const list = run({ op: "add-list", name: "Stops", kind: "several" })[0].list!;
  run({ op: "add-item", list, name: "Park", photo: "file:" + key });
  expect(store.archive.unused([key])).toEqual([]);
});

test("A CID must match in full and a shared domain cannot outweigh the wrong name or city", () => {
  const spot = {
    displayName: { text: "Green Garden" }, websiteUri: "https://shops.example/garden",
    googleMapsUri: "https://maps.google.com/?cid=1234", location: { latitude: 20, longitude: 10 },
  };
  expect(pickPlace([spot], { cid: "123", name: "Green Garden" })).toBeUndefined();
  expect(pickPlace([spot], { name: "Blue Harbor", site: "shops.example", near: { lat: 40, lng: 10 } })).toBeUndefined();
});

test("A map link naming a place ID cannot resolve to another branch with the same name", async () => {
  const other = { id: "different", displayName: { text: "Green Garden" } };
  const get = (async () => Response.json({ ...other, places: [other] })) as unknown as typeof fetch;
  const href = "https://www.google.com/maps/search/?query=Green+Garden&query_place_id=original";
  expect(await lookup({ name: "Green Garden", href }, "key", get)).toBeNull();
});

test("A map link with only a number finds its place whatever it was called, and one without a position searches the whole city", async () => {
  const cid = "1234567890123456789", spot = {
    id: "found", displayName: { text: "Jardín Verde" }, googleMapsUri: `https://maps.google.com/?cid=${cid}`, location: { latitude: 20.05, longitude: 10 },
  };
  const get = (async (url: string) => Response.json(url.includes("searchText") ? { places: [{ ...spot, displayName: { text: "Green Garden" } }] } : spot)) as unknown as typeof fetch;
  const found = (href: string) => lookup({ name: "Green Garden", href, near: { lat: 20, lng: 10 } }, "key", get);
  expect((await found(`https://maps.google.com/?cid=${cid}`))?.name).toBe("Jardín Verde");
  expect((await found("https://www.google.com/maps/search/?api=1&query=Green+Garden"))?.name).toBe("Green Garden");
});

test("A listing counts beds separately from bedrooms and partial facts preserve the original layout", async () => {
  const { store, run, trip } = workspace();
  const list = run({ op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const extras: [string, string][] = [["Layout", "3 bedrooms, 5 beds, 4 baths and a crib"]];
  const id = run({ op: "add-item", list, name: "Cottage", extras })[0].item!;
  const room = await readRoom("<title>Cottage · 3 bedrooms · 5 beds · 4 baths</title>", "10");
  expect(room?.fields.details).toEqual({ bedrooms: 3, beds: 5, baths: 4 });
  fill(store, id, { fields: { details: { bedrooms: 3 } }, photos: [] });
  expect(trip().lists[0].items[0].extras).toEqual(extras);
});

test("Votes for a stay follow the room, dates and guest count across alternative links", async () => {
  const { say, bot, kim, store, trip } = workspace();
  globalThis.fetch = (async () => new Response("<title>Orchard Cottage</title>")) as never;
  const quote = async (day: string, guests: number, extra = "") => {
    const url = `https://www.airbnb.com/rooms/42?check_in=2027-02-${day}&check_out=2027-02-22&adults=${guests}${extra}`;
    const { message } = await say(bot, `:::items rows\n- [Orchard Cottage](${url})\n:::`);
    return /\?item=(\w+)/.exec(message.text)![1];
  };
  const first = await quote("18", 2);
  updateLists(store, kim, { ops: [{ op: "vote", item: first, level: "want" }] }, () => {});
  const otherDay = await quote("19", 2), otherGroup = await quote("18", 3);
  expect(await quote("18", 2, "&ref=copy")).toBe(first);
  expect(new Set([first, otherDay, otherGroup]).size).toBe(3);
  expect(new Set(trip().unlisted?.map(item => item.name)).size).toBe(3);
  expect(trip().unlisted?.map(item => item.votes)).toEqual([{ kim: "want" }, {}, {}]);
});

test("Changing a listing during lookup discards the old result and leaves the new one due", async () => {
  const { run, trip, ctx, store } = workspace();
  const list = run({ op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const old = "https://www.airbnb.com/rooms/42?check_in=2027-02-01&check_out=2027-02-22";
  const href = "https://www.airbnb.com/rooms/43";
  const item = run({ op: "add-item", list, name: "Cottage", href: old })[0].item!;
  globalThis.fetch = (async () => new Response("<title>Cottage · 9 bedrooms</title>")) as never;
  const pending = fillItems(ctx);
  run({ op: "edit-item", item, href });
  await pending;
  expect(trip().lists[0].items[0].details).toBeUndefined();
  expect(dueItems(store, 1)).toMatchObject([{ id: item, href }]);
  expect(knownItem(store, { href: old })).toBeUndefined();
});

test("A place Google couldn't be asked about stays due, and one it doesn't know does not", async () => {
  const { ctx, kim, bot, store, say, trip } = workspace();
  ctx.env.GOOGLE_MAPS_API_KEY = "key";
  let later: Promise<unknown> = Promise.resolve(), answer = () => new Response("", { status: 503 });
  ctx.later = work => { later = work; };
  globalThis.fetch = (async () => answer()) as never;
  await say(bot, ":::items rows\n- [Green Garden](https://maps.google.com/?cid=1234)\n:::");
  await later;
  expect(dueItems(store, 9).map(item => item.name)).toEqual(["Green Garden"]);
  const spot = { id: "found", displayName: { text: "Green Garden" }, googleMapsUri: "https://maps.google.com/?cid=1234", location: { latitude: 20, longitude: 10 } };
  answer = () => Response.json(spot);
  await fillItems(ctx);
  expect(tripState(store, kim.id).unlisted?.[0]).toMatchObject({ lat: 20, lng: 10 });
  answer = () => Response.json({ places: [] });
  await say(bot, ":::items rows\n- [Blue Harbor](https://maps.google.com/?cid=99)\n:::");
  expect([dueItems(store, 9), trip().unlisted?.length]).toEqual([[], 2]);
});

test("A photo copied after its item became another listing leaves no file behind", async () => {
  const { run, ctx, objects, trip } = workspace();
  const list = run({ op: "add-list", name: "Stops", kind: "several" })[0].list!;
  const item = run({ op: "add-item", list, name: "Park", href: "https://park.example" })[0].item!;
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith("park.gif")) {
      run({ op: "edit-item", item, href: "https://garden.example" });
      return new Response("GIF89a", { headers: { "content-type": "image/gif" } });
    }
    return new Response('<meta property="og:image" content="/park.gif">', { headers: { "content-type": "text/html" } });
  }) as never;
  let later: Promise<unknown> = Promise.resolve();
  ctx.later = work => { later = work; };
  await fillItems(ctx);
  await later;
  expect([trip().lists[0].items[0].photos, objects.size]).toEqual([undefined, 0]);
});

test("Pictures a stopped server had not copied yet are copied by the next one, covers first", async () => {
  const { ctx, bot, store, say, trip } = workspace();
  const pictures = { one: 3, two: 2 }, asked: string[] = [];
  ctx.env.GOOGLE_MAPS_API_KEY = "key";
  let running = true;
  ctx.alive = () => running;
  let later: Promise<unknown> = Promise.resolve();
  ctx.later = work => { later = work; };
  globalThis.fetch = (async (url: string, init: { body?: string }) => {
    if (url.includes("/photos/")) {
      asked.push(url.split("/v1/")[1].split("/media")[0]);
      running = false;
      return new Response("GIF89a", { headers: { "content-type": "image/gif" } });
    }
    const id = init.body!.includes("Garden") ? "one" : "two";
    return Response.json({ places: [{ id, displayName: { text: id === "one" ? "Garden" : "Harbor" }, photos: Array.from({ length: pictures[id] }, (_, n) => ({ name: `${id}/photos/${n}` })) }] });
  }) as never;
  await say(bot, ":::items rows\n- [Garden](https://www.google.com/maps/search/?api=1&query=Garden)\n- [Harbor](https://www.google.com/maps/search/?api=1&query=Harbor)\n:::");
  await later;
  const photos = () => trip().unlisted!.map(item => item.photos?.length ?? 0).sort();
  expect(photos()).toEqual([0, 0]);
  running = true;
  asked.length = 0;
  ctx.alive = () => true;
  await copyPhotos({ ...ctx });
  expect([photos(), photosWaiting(store)]).toEqual([[2, 3], false]);
  expect(asked.slice(0, 2).sort()).toEqual(["one/photos/0", "two/photos/0"]);
});

test("An exact edit refuses an overlapping second match", () => {
  expect(() => editText("aaa", [{ old: "aa", new: "b" }], "read")).toThrow();
});

test("An edit cannot overwrite a page changed during its read", async () => {
  const { ctx, store, bot, channel } = workspace();
  const page = await publishArtifact(ctx, bot, { title: "Draft", channel, content: "Draft" });
  const editing = editArtifact(ctx, bot, { id: page.id, edits: [{ old: "Draft", new: "Edited" }] });
  store.publish(bot, { channel, id: page.id, title: "New", key: "new" });
  await expect(editing).rejects.toThrow();
  expect(store.versions(page.id)[0].title).toBe("New");
});

test("An edit cannot overwrite a message changed during lookup", async () => {
  const { ctx, store, bot, say } = workspace();
  const { message } = await say(bot, "Draft");
  globalThis.fetch = (async () => new Response("<title>Park</title>", { headers: { "content-type": "text/html" } })) as never;
  const updating = editMessage(ctx, bot.id, message.seq, { text: ":::items rows\n- [Park](https://park.example)\n:::" });
  store.edit(bot.id, message.seq, { text: "New" });
  await expect(updating).rejects.toThrow();
  expect(store.message(message.seq).text).toBe("New");
});

const pollText = ":::poll several\nWhen?\n- Friday\n- Sunday\n:::";
test("A poll keeps its votes by its ID or its question, only in its own document, and narrowing to one starts fresh", async () => {
  const { ctx, store, bot, kim, say } = workspace();
  const { message } = await say(bot, pollText);
  const id = /id=(\w+)/.exec(message.text)![1];
  store.votePoll(kim.id, id, "Friday", true);
  store.votePoll(kim.id, id, "Sunday", true);
  const edit = async (text: string) => (await editMessage(ctx, bot.id, message.seq, { text })).message.text;
  expect(await edit(message.text.replace("When?", "Which day?"))).toContain(id);
  expect(await edit(message.text)).toContain(id);
  expect(await edit(pollText.replace("Friday", "Saturday"))).toContain(id);
  expect((await say(bot, message.text)).message.text).not.toContain(id);
  // The same choices under another question are another poll.
  expect(await edit(pollText.replace("When?", "When not?"))).not.toContain(id);
  expect(store.polls()[id]).toEqual({ Friday: [kim.id], Sunday: [kim.id] });
});

test("An unsuccessful page write leaves no suggestions, polls or HTML", async () => {
  const { ctx, store, bot, channel, trip, objects } = workspace();
  const put = ctx.env.FILES.put.bind(ctx.env.FILES);
  ctx.env.FILES.put = (async (key, body, options) => {
    if (options?.customMetadata?.format === "markdown") throw new Error("Out of storage");
    return put(key, body, options);
  }) as R2Bucket["put"];
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as never;
  const content = [pollText, ":::html\n<p>Hi</p>\n:::", ":::items rows\n- [Park](https://park.example)\n:::"].join("\n");
  await expect(publishArtifact(ctx, bot, { channel, title: "Guide", content })).rejects.toThrow("Out of storage");
  expect([trip().unlisted ?? [], store.artifacts(), store.sql("SELECT id FROM polls"), objects.size]).toEqual([[], [], [], 0]);
});

test("A rejected message rolls back every suggestion it would have saved", async () => {
  const { ctx, store, kim, channel, trip } = workspace();
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as never;
  const text = ":::items rows\n- [Park](https://park.example)\n:::\n:::items rows list=aaaaaaaaaaaaaaaa\n- [Pier](https://pier.example)\n:::";
  await expect(sendMessage(ctx, kim, { channel, text }, [], "human")).rejects.toThrow();
  expect(trip().unlisted).toBeUndefined();
  expect(store.history(channel)).toEqual([]);
});

test("A quoted HTML key keeps its original body", async () => {
  const { ctx, bot, say } = workspace();
  const { message } = await say(bot, ":::html\n<b>Garden</b>\n:::");
  const key = /key=([\w-]+)/.exec(message.text)![1];
  const { message: reused } = await say(bot, `:::html title="Poster" key="${key}"\n:::`);
  expect(await withHtml(ctx, reused.text)).toContain("<b>Garden</b>");
});

test("A quoted list receives every place and its source on a long page", async () => {
  const { ctx, store, bot, channel, run, trip } = workspace();
  const list = run({ op: "add-list", name: "Places", kind: "several", type: "place" })[0].list!;
  ctx.env.GOOGLE_MAPS_API_KEY = "key";
  const work: Promise<unknown>[] = [];
  ctx.later = task => work.push(task);
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const { textQuery: text } = JSON.parse(String(init.body));
    return Response.json({ places: [{ id: text, displayName: { text }, rating: 4 }] });
  }) as never;
  const names = Array.from({ length: 112 }, (_, i) => "- Garden" + i);
  const content = [`:::items map list="${list}"`, ...names, ":::"].join("\n");
  const page = await publishArtifact(ctx, bot, { title: "Parks", channel, content });
  await Promise.all(work);
  const items = trip().lists[0].items;
  expect(items).toHaveLength(112);
  expect(items.every(item => item.source === page.id && item.rating === 4)).toBe(true);
  expect(dueItems(store, 1)).toEqual([]);
  expect((await (await ctx.env.FILES.get("pages/" + page.key))!.text()).match(/\?item=/g)).toHaveLength(112);
});

test("Concurrent publications that find the same place both link to its one saved item", async () => {
  const { ctx, bot, channel, trip, objects } = workspace();
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as never;
  const content = ":::items rows\n- [Market](https://market.example)\n:::";
  const pages = await Promise.all(["East", "West"].map(title => publishArtifact(ctx, bot, { channel, title, content })));
  expect(trip().unlisted).toHaveLength(1);
  for (const page of pages) expect(await (await ctx.env.FILES.get("pages/" + page.key))!.text()).toContain("?item=" + trip().unlisted![0].id);
  expect(objects.size).toBe(2);
});

test("A link saved in two lists leads to the item in the list a block names", async () => {
  const { bot, say, run } = workspace();
  const href = "https://park.example";
  const [first, second] = ["Days", "Ideas"].map(name => {
    const list = run({ op: "add-list", name, kind: "several" })[0].list!;
    return { list, item: run({ op: "add-item", list, name: "Park", href })[0].item! };
  });
  const { message } = await say(bot, [first, second].map(({ list }) => `:::items rows list=${list}\n- [Park](${href})\n:::`).join("\n"));
  expect([...message.text.matchAll(/\?item=(\w+)/g)].map(match => match[1])).toEqual([first.item, second.item]);
});

test("A block whose links turn out to be one item is refused, since nobody could edit it afterwards", async () => {
  const { ctx, bot, kim, say, store, trip } = workspace();
  ctx.env.GOOGLE_MAPS_API_KEY = "key";
  globalThis.fetch = (async () => Response.json({ places: [{ id: "garden", displayName: { text: "Garden" }, websiteUri: "https://garden.example" }] })) as never;
  await expect(say(bot, ":::items rows\n- [Garden](https://garden.example)\n- [Garden](https://www.garden.example/en)\n:::")).rejects.toThrow("twice");
  expect([trip().unlisted, store.history(store.state(kim.id).channels[0].id)]).toEqual([undefined, []]);
});

test("A suggestion someone keeps has its listing read again when it is due", () => {
  const { store, bot, kim } = workspace();
  const found = { fields: { origin: "google:park", rating: 4 }, photos: [] };
  suggest(store, bot, { id: "a".repeat(16), name: "Park", found, tried: true });
  expect(nextLookup(store)).toBeNull();
  updateLists(store, kim, { ops: [{ op: "vote", item: "a".repeat(16), level: "want" }] }, () => {});
  expect(nextLookup(store)).toBe(1000 + 14 * 86_400_000);
});

test("Nothing in a webhook’s text becomes a block", async () => {
  const { ctx, bot, channel } = workspace();
  const { message } = await sendMessage(ctx, bot, { channel, text: "Done\n:::html key=another-space\n:::" }, [], "webhook");
  expect(parseDoc(message.text).parts).toMatchObject([{ kind: "text" }]);
});
