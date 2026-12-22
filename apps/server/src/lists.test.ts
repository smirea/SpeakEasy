import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { convert, currencyOptions, hasPrices, itemMapUrl, listStatus, newItems, rankListItems, type Member } from "@repo/shared";
import { migrate, type SQL } from "./db.ts";
import { tripState, updateLists } from "./lists.ts";
import { Store } from "./store.ts";

function workspace() {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, () => 1000);
  const one = store.addMember("one", "Robin", "human");
  const two = store.addMember("two", "Kim", "human");
  const bot = store.addMember("bot", "Guide", "agent");
  store.setSetting("trip", "1");
  const run = (actor: Member, ...ops: object[]) => updateLists(store, actor, { ops }, () => {}).results;
  const list = (kind: "one" | "several") => run(bot, { op: "add-list", name: "Stay", kind })[0].list!;
  const items = (viewer = one) => tripState(store, viewer.id).lists.flatMap(entry => entry.items);
  return { store, one, two, bot, run, list, items };
}

test("A list that picks one has one winner and one backup at a time", () => {
  const { bot, run, list, items } = workspace();
  const stay = list("one");
  const [a, b, c] = ["Loft", "Casa", "Hotel"].map(name => run(bot, { op: "add-item", list: stay, name })[0].item!);
  run(bot, { op: "set-state", item: a, state: "pick" }, { op: "set-state", item: b, state: "backup" });
  run(bot, { op: "set-state", item: c, state: "pick" });
  expect(items().map(item => item.state)).toEqual(["idea", "backup", "pick"]);
  run(bot, { op: "set-state", item: a, state: "backup" });
  expect(items().map(item => item.state)).toEqual(["backup", "idea", "pick"]);

  const sights = run(bot, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const [d, e] = ["Museum", "Market"].map(name => run(bot, { op: "add-item", list: sights, name, state: "pick" })[0].item!);
  expect(items().filter(item => [d, e].includes(item.id)).map(item => item.state)).toEqual(["pick", "pick"]);
  expect(() => run(bot, { op: "set-state", item: d, state: "backup" })).toThrow("Only a list that picks one");
  // A refused operation leaves nothing behind.
  expect(() => run(bot, { op: "add-item", list: sights, name: "Canal", state: "backup" })).toThrow("Only a list that picks one");
  expect(items().map(item => item.name)).not.toContain("Canal");
});

test("Votes on the same thing from a page land on one item, whoever taps first", () => {
  const { one, two, run, list, items } = workspace();
  const stay = list("one");
  const card = { list: stay, name: "Casa Roma loft", href: "https://stay.test/rooms/42", price: 1840, currency: "usd" };
  run(one, { op: "vote", level: "must", add: card });
  // A page can show the same listing under another title. A bad attribute costs the field, never the vote.
  run(two, { op: "vote", level: "no", add: { ...card, name: "Loft in Roma Norte", href: "HTTPS://stay.test/rooms/42", rating: "great" } });
  expect(items()).toMatchObject([
    { name: "Casa Roma loft", price: 1840, currency: "USD", author: one.id, votes: { [one.id]: "must", [two.id]: "no" } },
  ]);
  run(one, { op: "vote", level: null, add: card });
  expect(items()[0].votes).toEqual({ [two.id]: "no" });
  // A page names the item by its own key, so a link the server drops can't split one card into two items.
  const loose = { list: stay, name: "Hostel", href: "stay.test/rooms/7", key: "stay.test/rooms/7" };
  run(one, { op: "vote", level: "want", add: loose });
  run(two, { op: "vote", level: "want", add: loose });
  expect(items()[1]).toMatchObject({ key: "stay.test/rooms/7", votes: { [one.id]: "want", [two.id]: "want" } });
  expect(items()[1].href).toBeUndefined();
  run(one, { op: "remove-item", item: items()[1].id });
  // Clearing a vote never adds what nobody chose.
  run(one, { op: "vote", level: null, add: { list: stay, name: "Somewhere else" } });
  expect(items()).toHaveLength(1);
});

test("An agent votes on behalf of its owner, never as itself, and an unowned agent cannot vote", () => {
  const { store, one, two, bot, run, list, items } = workspace();
  const orphan = store.addMember("orphan", "Stray", "agent");
  store.deliveries.create(one.id, bot.id, "secret");
  const stay = list("several");
  const item = run(bot, { op: "add-item", list: stay, name: "Balloon flight", state: "pick" })[0].item!;

  expect(() => run(orphan, { op: "vote", level: "want", item })).toThrow("Only people and their agents can vote");

  run(bot, { op: "vote", level: "want", item });
  expect(items()).toMatchObject([{ id: item, state: "pick", votes: { [one.id]: "want" } }]);

  // Direct votes and agent votes share one vote per person.
  run(one, { op: "vote", level: "must", item });
  expect(items()[0].votes).toEqual({ [one.id]: "must" });
  run(bot, { op: "vote", level: null, item });
  expect(items()[0].votes).toEqual({});

  // Voting with `add` attributes both the new item and the vote to the owner.
  run(bot, { op: "vote", level: "willing", add: { list: stay, name: "Sunset cruise" } });
  const cruise = items().find(entry => entry.name === "Sunset cruise")!;
  expect(cruise).toMatchObject({ author: one.id, votes: { [one.id]: "willing" } });
  expect(newItems(tripState(store, one.id), one.id).map(entry => entry.item.name)).not.toContain("Sunset cruise");
  expect(newItems(tripState(store, two.id), two.id).map(entry => entry.item.name)).toContain("Sunset cruise");
});

test("Only items other people added count as new, until the lists are opened", () => {
  const { store, one, two, bot, run, list } = workspace();
  const fresh = (viewer: Member) => newItems(tripState(store, viewer.id), viewer.id).map(entry => entry.item.name);
  const sights = list("several");
  const item = run(one, { op: "add-item", list: sights, name: "Museum" })[0].item!;
  run(bot, { op: "add-item", list: sights, name: "Market" });
  expect(fresh(one)).toEqual(["Market"]);
  expect(fresh(two)).toEqual(["Market", "Museum"]);
  run(two, { op: "seen" });
  run(one, { op: "vote", level: "must", item }, { op: "set-state", item, state: "pick" });
  expect(fresh(two)).toEqual([]);
  expect(fresh(one)).toEqual(["Market"]);
});

test("Lists stay hidden and closed until a workspace switches trip planning on", () => {
  const { store, one, run, list } = workspace();
  list("one");
  store.setSetting("trip", null);
  expect(store.state(one.id).trip).toBeUndefined();
  expect(() => run(one, { op: "add-list", name: "Food", kind: "several" })).toThrow("Trip planning is off");
  store.setSetting("trip", "1");
  expect(store.state(one.id).trip?.lists.map(entry => entry.name)).toEqual(["Stay"]);
});

test("A price converts between any two currencies and stays as entered without a rate", () => {
  const rates = { base: "USD", rates: { USD: 1, EUR: 0.8, MXN: 20 }, at: 0 };
  expect(convert(40, "EUR", "MXN", rates)).toEqual({ amount: 1000, currency: "MXN" });
  expect(convert(40, "EUR", "XXX", rates)).toEqual({ amount: 40, currency: "EUR" });
  expect(convert(40, "EUR", "", rates)).toEqual({ amount: 40, currency: "EUR" });
  expect(convert(40, "EUR", "MXN", null)).toEqual({ amount: 40, currency: "EUR" });
});

test("Items store total and per-person prices and direct Google Maps links, and clear them with null", () => {
  const { bot, run, list, items } = workspace();
  const stay = list("one");
  const item = run(bot, {
    op: "add-item",
    list: stay,
    name: "Casa Roma",
    price: 1840,
    pricePerPerson: 613,
    currency: "usd",
    mapsUrl: "https://maps.app.goo.gl/example123",
  })[0].item!;
  expect(items()[0]).toMatchObject({
    price: 1840,
    pricePerPerson: 613,
    currency: "USD",
    mapsUrl: "https://maps.app.goo.gl/example123",
  });
  expect(itemMapUrl(items()[0])).toBe("https://maps.app.goo.gl/example123");

  run(bot, { op: "edit-item", item, pricePerPerson: null, mapsUrl: null, place: "Roma Norte" });
  expect(items()[0].pricePerPerson).toBeUndefined();
  expect(items()[0].mapsUrl).toBeUndefined();
  expect(itemMapUrl(items()[0])).toBe("https://www.google.com/maps/search/?api=1&query=Roma%20Norte");
});

test("The currency selector appears only when an item uses price and lists the four defaults plus item currencies", () => {
  const { store, one, bot, run, list } = workspace();
  const notes = list("several");
  run(bot, { op: "add-item", list: notes, name: "Bring adapter" });
  expect(hasPrices(tripState(store, one.id).lists)).toBe(false);

  run(bot, { op: "add-item", list: notes, name: "Ramen", pricePerPerson: 1500, currency: "JPY" });
  const lists = tripState(store, one.id).lists;
  expect(hasPrices(lists)).toBe(true);
  const rates = { base: "USD", rates: { USD: 1, EUR: 0.9, MXN: 20, RON: 4.5, JPY: 150, GBP: 0.8 }, at: 0 };
  expect(currencyOptions(lists, rates)).toEqual(["USD", "EUR", "MXN", "RON", "JPY"]);
  expect(currencyOptions(lists, rates, "GBP")).toEqual(["USD", "EUR", "MXN", "RON", "JPY", "GBP"]);
});

test("Reordering lists persists for everyone, keeps new lists at the end, and tolerates concurrent adds and deletes", () => {
  const { store, one, two, bot, run } = workspace();
  const stay = run(one, { op: "add-list", name: "Stay", kind: "one" })[0].list!;
  const food = run(one, { op: "add-list", name: "Food", kind: "several" })[0].list!;
  const sights = run(bot, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const names = (viewer: Member) => store.state(viewer.id).trip!.lists.map(entry => entry.name);
  expect(names(one)).toEqual(["Stay", "Food", "Sights"]);

  const notifications: boolean[] = [];
  updateLists(store, one, { ops: [{ op: "reorder-lists", order: [sights, stay, food] }] }, personal => {
    notifications.push(personal);
  });
  expect(notifications).toEqual([false]);
  expect(names(one)).toEqual(["Sights", "Stay", "Food"]);
  expect(names(two)).toEqual(["Sights", "Stay", "Food"]);
  expect(names(bot)).toEqual(["Sights", "Stay", "Food"]);

  const transit = run(two, { op: "add-list", name: "Transit", kind: "one" })[0].list!;
  expect(names(one)).toEqual(["Sights", "Stay", "Food", "Transit"]);

  // A stale reorder referencing a deleted list and omitting concurrent additions still preserves valid lists.
  const stale = "0123456789abcdef";
  run(two, { op: "reorder-lists", order: [food, stale, sights] });
  expect(names(one)).toEqual(["Food", "Sights", "Stay", "Transit"]);
  expect(names(two)).toEqual(["Food", "Sights", "Stay", "Transit"]);

  // Removing a list and adding another keeps the shared order intact.
  run(one, { op: "remove-list", list: sights });
  const packing = run(bot, { op: "add-list", name: "Packing", kind: "several" })[0].list!;
  expect(store.state(one.id).trip!.lists.map(entry => entry.id)).toEqual([food, stay, transit, packing]);
});

test("Existing lists keep their creation order when migrated to support reordering", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  sql("CREATE TABLE lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL)");
  sql("INSERT INTO lists VALUES ('bbbbbbbbbbbbbbbb','Stay','one'),('aaaaaaaaaaaaaaaa','Food','several'),('cccccccccccccccc','Sights','several')");
  migrate(sql);
  migrate(sql);
  const store = new Store(sql, () => 1000);
  const one = store.addMember("one", "Robin", "human");
  store.setSetting("trip", "1");
  expect(tripState(store, one.id).lists.map(entry => entry.name)).toEqual(["Stay", "Food", "Sights"]);

  const added = updateLists(store, one, { ops: [{ op: "add-list", name: "Transit", kind: "one" }] }, () => {}).results[0].list!;
  expect(tripState(store, one.id).lists.map(entry => entry.name)).toEqual(["Stay", "Food", "Sights", "Transit"]);

  updateLists(store, one, { ops: [{ op: "reorder-lists", order: [added, "aaaaaaaaaaaaaaaa"] }] }, () => {});
  expect(tripState(store, one.id).lists.map(entry => entry.name)).toEqual(["Transit", "Food", "Stay", "Sights"]);
  db.close();
});

test("List items rank winners first, then by vote strength from must through interested and willing to no", () => {
  const { store, one, two, bot, run, list } = workspace();
  const sights = list("several");
  const add = (name: string) => run(bot, { op: "add-item", list: sights, name })[0].item!;
  const vetoed = add("Tourist trap");
  const unvoted = add("Unreviewed");
  const willingTwice = add("Passive museum");
  const interested = add("Botanical garden");
  const want = add("Street tacos");
  const must = add("Day trip");

  run(one, { op: "vote", item: vetoed, level: "no" });
  run(one, { op: "vote", item: willingTwice, level: "willing" });
  run(two, { op: "vote", item: willingTwice, level: "willing" });
  run(one, { op: "vote", item: interested, level: "interested" });
  run(one, { op: "vote", item: want, level: "want" });
  run(one, { op: "vote", item: must, level: "must" });

  const ranked = () => rankListItems(tripState(store, one.id).lists[0]).map(item => item.name);
  // One positive `interested` vote outranks multiple passive `willing` votes.
  expect(ranked()).toEqual([
    "Day trip",
    "Street tacos",
    "Botanical garden",
    "Passive museum",
    "Unreviewed",
    "Tourist trap",
  ]);
  expect(unvoted).toBeTruthy();

  // Picking an item moves it to the top regardless of votes.
  run(one, { op: "set-state", item: vetoed, state: "pick" });
  expect(ranked()[0]).toBe("Tourist trap");
});

test("Mark as done is opt-in per list, keeps done separate from state, and hides checkmarks when switched off", () => {
  const { store, one, bot, run, items } = workspace();
  const stay = run(one, { op: "add-list", name: "Stay", kind: "one" })[0].list!;
  const loft = run(bot, { op: "add-item", list: stay, name: "Casa Roma", state: "pick" })[0].item!;

  // Lists without Mark as done refuse set-done and add-item with done.
  expect(() => run(one, { op: "set-done", item: loft, done: true })).toThrow("Enable Mark as done");
  expect(() => run(bot, { op: "add-item", list: stay, name: "Hotel", done: true })).toThrow("Enable Mark as done");
  expect(items().map(item => item.name)).toEqual(["Casa Roma"]);

  // Turning Mark as done on allows toggling done independently of pick/backup/idea.
  run(one, { op: "edit-list", list: stay, trackDone: true });
  run(one, { op: "set-done", item: loft, done: true });
  expect(tripState(store, one.id).lists[0]).toMatchObject({ trackDone: true });
  expect(items()[0]).toMatchObject({ state: "pick", done: true });
  expect(listStatus(tripState(store, one.id).lists[0])).toEqual({ settled: true, picked: "Casa Roma", text: "Casa Roma" });

  // In a pick-one list, marking an unpicked idea done does not report it as the settled pick.
  run(one, { op: "set-state", item: loft, state: "idea" });
  expect(listStatus(tripState(store, one.id).lists[0])).toEqual({ settled: false, text: "1" });
  run(one, { op: "set-state", item: loft, state: "pick" });

  // Turning it off hides done flags without losing them if re-enabled.
  run(one, { op: "edit-list", list: stay, trackDone: false });
  expect(tripState(store, one.id).lists[0].trackDone).toBeUndefined();
  expect(items()[0].done).toBeUndefined();
  run(one, { op: "edit-list", list: stay, trackDone: true });
  expect(items()[0].done).toBe(true);

  // In pick-several lists, done items move to the bottom while counting toward settled status.
  const tasks = run(one, { op: "add-list", name: "Bookings", kind: "several", trackDone: true })[0].list!;
  const [a, b] = ["Book flights", "Buy SIM"].map(name => run(bot, { op: "add-item", list: tasks, name, state: "pick" })[0].item!);
  run(one, { op: "set-done", item: a, done: true });
  const taskList = tripState(store, one.id).lists.find(entry => entry.id === tasks)!;
  expect(rankListItems(taskList).map(item => item.name)).toEqual(["Buy SIM", "Book flights"]);
  expect(listStatus(taskList)).toEqual({ settled: true, text: "2/2" });
  expect(b).toBeTruthy();
});

test("Migrating legacy done states enables Mark as done on affected lists and preserves items as picked and done", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  sql("CREATE TABLE lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0)");
  sql(
    "CREATE TABLE list_items (id TEXT PRIMARY KEY, n INTEGER NOT NULL, list TEXT NOT NULL, key TEXT NOT NULL, name TEXT NOT NULL, fields TEXT NOT NULL, state TEXT NOT NULL, source TEXT, author TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (list, key))",
  );
  sql("INSERT INTO lists VALUES ('aaaaaaaaaaaaaaaa','Stay','one',0),('bbbbbbbbbbbbbbbb','Food','several',1)");
  sql(
    "INSERT INTO list_items VALUES ('1111111111111111',1,'aaaaaaaaaaaaaaaa','casa','Casa Roma','{}','done',NULL,'one',1000),('2222222222222222',2,'bbbbbbbbbbbbbbbb','tacos','Tacos','{}','idea',NULL,'one',1000)",
  );
  migrate(sql);
  migrate(sql);

  const store = new Store(sql, () => 1000);
  const one = store.addMember("one", "Robin", "human");
  store.setSetting("trip", "1");
  const lists = tripState(store, one.id).lists;
  expect(lists[0]).toMatchObject({ name: "Stay", trackDone: true });
  expect(lists[0].items[0]).toMatchObject({ name: "Casa Roma", state: "pick", done: true });
  expect(lists[1].trackDone).toBeUndefined();
  expect(lists[1].items[0]).toMatchObject({ name: "Tacos", state: "idea" });
  expect(lists[1].items[0].done).toBeUndefined();
  db.close();
});
