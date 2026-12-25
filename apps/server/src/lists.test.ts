import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { convert, currencyOptions, findItem, hasPrices, itemMapUrl, itinerary, listStatus, logText, newItems, rankListItems, type Member } from "@repo/shared";
import { migrate, type SQL } from "./db.ts";
import { dueItems, fill, knownItem, proposalsOf, restoreTrip, suggest, tripState, updateLists } from "./lists.ts";
import { Store } from "./store.ts";

function workspace(now = () => 1000) {
  const db = new Database(":memory:");
  const store = new Store((sql, ...args) => db.query(sql).all(...args) as never, now, run => db.transaction(run)());
  const one = store.addMember("one", "Robin", "human");
  const two = store.addMember("two", "Kim", "human");
  const bot = store.addMember("bot", "Guide", "agent");
  store.setSetting("trip", "1");
  const run = (actor: Member, ...ops: object[]) => updateLists(store, actor, { ops }, () => {}).results;
  const runAsAdmin = (actor: Member, ...ops: object[]) => updateLists(store, actor, { ops }, () => {}, true).results;
  const list = (kind: "one" | "several") => run(bot, { op: "add-list", name: "Stay", kind })[0].list!;
  const items = (viewer = one) => tripState(store, viewer.id).lists.flatMap(entry => entry.items);
  return { store, one, two, bot, run, runAsAdmin, list, items };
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

test("Only an admin deletes a list, and its history keeps who did what and what an agent did for its owner", () => {
  const { store, one, two, bot, run, runAsAdmin } = workspace();
  store.deliveries.create(one.id, bot.id, "secret");
  const sights = run(two, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const item = run(two, { op: "add-item", list: sights, name: "Museum" })[0].item!;
  run(bot, { op: "vote", level: "must", item });
  expect(() => run(two, { op: "remove-list", list: sights })).toThrow("Only an admin can delete a list");
  runAsAdmin(one, { op: "remove-list", list: sights });
  const log = tripState(store, one.id).listLog!;
  const names: Record<string, string> = { [one.id]: one.name };
  expect(log.map(entry => [entry.by, logText(entry, id => names[id])])).toEqual([
    [one.id, "deleted the list Sights"],
    [bot.id, "voted Must on Museum for Robin"],
    [two.id, "added Museum to Sights"],
    [two.id, "made the list Sights"],
  ]);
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
  const { store, one, two, bot, run, runAsAdmin } = workspace();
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
  runAsAdmin(one, { op: "remove-list", list: sights });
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

test("A confirmed plan moves, reopens or disappears only with a deliberate override", () => {
  const { store, one, bot, run, runAsAdmin, list, items } = workspace();
  const sights = list("several");
  const item = run(bot, { op: "add-item", list: sights, name: "Balloon flight" })[0].item!;
  const { plan } = run(bot, { op: "schedule", item, date: "2027-01-05", time: "06:00" })[0];
  // Tentative plans move freely.
  run(one, { op: "edit-plan", plan, date: "2027-01-06" });
  run(one, { op: "edit-plan", plan, confirmed: true });
  expect(items()[0]).toMatchObject({ state: "pick", plans: [{ id: plan, date: "2027-01-06", time: "06:00", confirmed: true }] });
  // The booking number often arrives later, and writing it down moves nothing.
  run(one, { op: "edit-plan", plan, ref: "KX42" });
  // So does the zone its time was in all along.
  run(one, { op: "edit-plan", plan, zone: "Asia/Tokyo" });
  const before = tripState(store, one.id);
  for (const op of [
    { op: "edit-plan", plan, date: "2027-01-07" },
    { op: "edit-plan", plan, confirmed: false },
    { op: "edit-plan", plan, ref: null },
    { op: "edit-plan", plan, zone: "America/Los_Angeles" },
    { op: "edit-plan", plan, zone: null },
    { op: "schedule", item, date: "2027-01-06", time: "06:00", endTime: "09:00" },
    { op: "remove-plan", plan },
    { op: "remove-item", item },
  ]) {
    expect(() => runAsAdmin(bot, op)).toThrow("Balloon flight is booked for Wed, Jan 6 · 06:00 under KX42.");
    expect(tripState(store, one.id)).toEqual(before);
  }
  run(one, { op: "edit-plan", plan, date: "2027-01-07", override: true });
  expect(items()[0].plans).toMatchObject([{ date: "2027-01-07", confirmed: true, ref: "KX42" }]);
  run(one, { op: "remove-item", item, override: true });
  expect(tripState(store, one.id).log!.map(entry => [entry.action, entry.by])).toEqual([
    ["remove", one.id], ["move", one.id], ["zone", one.id], ["ref", one.id], ["confirm", one.id], ["move", one.id], ["schedule", bot.id],
  ]);
});

test("A refused change to something confirmed names every booking it would touch, and leaves nothing behind", () => {
  const { store, one, bot, run, list } = workspace();
  const sights = list("several");
  const book = (name: string, date: string) => run(bot, { op: "schedule", add: { list: sights, name }, date, confirmed: true });
  book("Balloon", "2027-01-05");
  book("Opera", "2027-01-06");
  const both = "Balloon is booked for Tue, Jan 5. Opera is booked for Wed, Jan 6.";
  const before = tripState(store, one.id), seq = store.seq();
  // Turning them into stays would give each a night it was never booked for.
  expect(() => run(bot, { op: "edit-list", list: sights, type: "stay" })).toThrow(both);
  expect(() => run(bot, { op: "schedule", add: { list: sights, name: "Balloon", note: "Changed" }, date: "2027-01-05", end: "2027-01-07" })).toThrow("Balloon is");
  expect([tripState(store, one.id), store.seq()]).toEqual([before, seq]);
  run(bot, { op: "edit-list", list: sights, type: "stay", override: true });
  const after = tripState(store, one.id);
  expect(after.lists[0].items.map(item => item.plans![0].end)).toEqual(["2027-01-06", "2027-01-07"]);
  expect(after.log!.slice(0, 2).map(entry => entry.action)).toEqual(["move", "move"]);
});

test("Scheduling the same thing twice refines one plan, and another day is a second visit", () => {
  const { store, bot, run } = workspace();
  const city = { name: "Mexico City", type: "city" };
  run(bot, { op: "schedule", add: city, date: "2027-01-02", end: "2027-01-05" });
  run(bot, { op: "schedule", add: city, date: "2027-01-02", end: "2027-01-06" });
  run(bot, { op: "schedule", add: city, date: "2027-01-08", end: "2027-01-11" });
  const { unlisted } = tripState(store, bot.id);
  expect(unlisted).toHaveLength(1);
  expect(unlisted![0].plans!.map(({ date, end }) => [date, end])).toEqual([["2027-01-02", "2027-01-06"], ["2027-01-08", "2027-01-11"]]);
  expect(() => run(bot, { op: "schedule", add: { name: "Hotel", type: "stay" }, date: "2027-01-08", end: "2027-01-07" })).toThrow("Check-out");
  expect(() => run(bot, { op: "schedule", add: { name: "Hotel", type: "stay" }, date: "2027-01-08", end: "2027-01-08" })).toThrow("Check-out");
  expect(tripState(store, bot.id).unlisted).toHaveLength(1);
});

test("An item takes its list's type unless it has its own, and only details that type knows", () => {
  const { bot, one, run, items } = workspace();
  const list = run(bot, { op: "add-list", name: "Places", kind: "several", type: "stay" })[0].list!;
  const item = run(bot, { op: "add-item", list, name: "Loft", details: { bedrooms: 3, checkIn: "15:00" } })[0].item!;
  run(bot, { op: "edit-item", item, details: { bedrooms: null, beds: 4 } });
  expect(items()[0]).toMatchObject({ type: "stay", details: { checkIn: "15:00", beds: 4 } });
  expect(items()[0].details).not.toHaveProperty("bedrooms");
  expect(() => run(bot, { op: "edit-item", item, details: { cuisine: "Thai" } })).toThrow('Stay has no "cuisine"');
  // A vote still counts when its page describes something the type doesn't have.
  run(one, { op: "vote", level: "want", add: { list, name: "Casa", details: { cuisine: "Thai", beds: 2, baths: "many" } } });
  expect(items()[1]).toMatchObject({ details: { beds: 2 }, votes: { [one.id]: "want" } });
  run(bot, { op: "edit-list", list, type: "activity" });
  expect(items()[0].type).toBe("activity");
});

test("Moving an item to another list keeps its votes, plans and type while enforcing the destination list's rules", () => {
  const { store, one, two, bot, run } = workspace();
  const staysA = run(bot, { op: "add-list", name: "Stays A", kind: "one", type: "stay" })[0].list!;
  const staysB = run(bot, { op: "add-list", name: "Stays B", kind: "one", type: "stay" })[0].list!;
  const ideas = run(bot, { op: "add-list", name: "Ideas", kind: "several", type: "activity" })[0].list!;

  const casa = run(bot, { op: "add-item", list: staysA, name: "Casa Roma", key: "airbnb-1", state: "pick", details: { bedrooms: 2 } })[0].item!;
  const patio = run(bot, { op: "add-item", list: staysA, name: "Patio Loft", key: "airbnb-2", state: "backup" })[0].item!;
  run(one, { op: "vote", item: casa, level: "must" });
  run(two, { op: "vote", item: casa, level: "want" });
  run(bot, { op: "schedule", item: casa, date: "2027-01-02", end: "2027-01-08", confirmed: true, ref: "HM123" });

  // Destination already has a pick, so moving another pick in demotes the moved item rather than replacing the winner.
  const existing = run(bot, { op: "add-item", list: staysB, name: "Condesa Flat", key: "airbnb-3", state: "pick" })[0].item!;
  run(one, { op: "move-item", item: casa, list: staysB });
  const afterStayMove = tripState(store, one.id);
  const movedCasa = afterStayMove.lists.find(l => l.id === staysB)!.items.find(i => i.id === casa)!;
  expect(movedCasa).toMatchObject({
    id: casa,
    state: "idea",
    type: "stay",
    details: { bedrooms: 2 },
    votes: { [one.id]: "must", [two.id]: "want" },
    plans: [{ date: "2027-01-02", end: "2027-01-08", confirmed: true, ref: "HM123" }],
  });
  expect(afterStayMove.lists.find(l => l.id === staysB)!.items.find(i => i.id === existing)!.state).toBe("pick");

  // Moving to the same list is a no-op.
  const seq = store.seq();
  run(one, { op: "move-item", item: casa, list: staysB });
  expect(store.seq()).toBe(seq);

  // Moving a backup into a pick-several list of another type drops backup and keeps its stay type intact.
  run(one, { op: "move-item", item: patio, list: ideas });
  const movedPatio = tripState(store, one.id).lists.find(l => l.id === ideas)!.items.find(i => i.id === patio)!;
  expect(movedPatio).toMatchObject({ id: patio, state: "idea", type: "stay" });

  // Moving into a list that already has the same key is refused and leaves the item untouched.
  run(bot, { op: "add-item", list: staysA, name: "Duplicate", key: "airbnb-1" });
  expect(() => run(one, { op: "move-item", item: casa, list: staysA })).toThrow('"Stays A" already has "Duplicate"');
  expect(tripState(store, one.id).lists.find(l => l.id === staysB)!.items.some(i => i.id === casa)).toBe(true);

  // Unlisted itinerary items can also move into a list.
  const flight = run(bot, { op: "schedule", add: { name: "Flight", type: "travel" }, date: "2027-01-02" })[0].item!;
  run(one, { op: "move-item", item: flight, list: ideas });
  const finalTrip = tripState(store, one.id);
  expect(finalTrip.unlisted).toBeUndefined();
  expect(finalTrip.lists.find(l => l.id === ideas)!.items.find(i => i.id === flight)).toMatchObject({ type: "travel" });
  expect(finalTrip.listLog!.filter(entry => entry.action === "move-item").map(entry => logText(entry))).toEqual([
    "moved Flight to Ideas",
    "moved Patio Loft from Stays A to Ideas",
    "moved Casa Roma from Stays A to Stays B",
  ]);
});

test("Deleting an item or list returns an undo token that restores its items, votes and plans", () => {
  const { store, one, two, bot, run, runAsAdmin } = workspace();
  const stays = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const casa = run(bot, { op: "add-item", list: stays, name: "Casa Roma", price: 900, currency: "USD" })[0].item!;
  run(one, { op: "vote", item: casa, level: "must" });
  run(two, { op: "vote", item: casa, level: "want" });
  run(bot, { op: "schedule", item: casa, date: "2027-01-02", end: "2027-01-06" });

  const itemUndo = run(one, { op: "remove-item", item: casa })[0].undo!;
  expect(tripState(store, one.id).lists[0].items).toHaveLength(0);
  run(one, { op: "undo", undo: itemUndo });
  expect(tripState(store, one.id).lists[0].items[0]).toMatchObject({
    id: casa,
    price: 900,
    votes: { [one.id]: "must", [two.id]: "want" },
    plans: [{ date: "2027-01-02", end: "2027-01-06" }],
  });
  // A consumed undo token cannot replay twice.
  expect(() => run(one, { op: "undo", undo: itemUndo })).toThrow("Nothing left to undo");

  const listUndo = runAsAdmin(one, { op: "remove-list", list: stays })[0].undo!;
  expect(tripState(store, one.id).lists).toHaveLength(0);
  run(one, { op: "undo", undo: listUndo });
  const after = tripState(store, one.id);
  expect(after.lists).toHaveLength(1);
  expect(after.lists[0].items[0]).toMatchObject({
    id: casa,
    votes: { [one.id]: "must", [two.id]: "want" },
    plans: [{ date: "2027-01-02", end: "2027-01-06" }],
  });
  expect(after.listLog!.slice(0, 2).map(entry => logText(entry))).toEqual([
    "restored the list Stays",
    "deleted the list Stays",
  ]);
});

test("A deleted item can still be shown by its ID with its votes, and deleting a list leaves its bookings on the itinerary", () => {
  const { store, one, bot, run, runAsAdmin } = workspace();
  const stays = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const add = (name: string) => run(bot, { op: "add-item", list: stays, name })[0].item!;
  const [booked, lost, dropped, copy] = ["Casa Roma", "Loft", "Hostel", "Casa"].map(add);
  run(one, { op: "vote", item: lost, level: "want" }, { op: "vote", item: dropped, level: "no" });
  run(bot, { op: "schedule", item: booked, date: "2027-01-02", end: "2027-01-08", confirmed: true, ref: "KX42" });
  const shown = (id: string) => findItem(tripState(store, one.id), id);
  const days = () => itinerary(tripState(store, one.id));

  run(one, { op: "remove-item", item: dropped });
  run(one, { op: "merge-items", from: copy, into: booked });
  // Its name is free again, and the new item is another one.
  const again = add("Hostel");
  expect(again).not.toBe(dropped);
  const before = days().days;
  runAsAdmin(one, { op: "remove-list", list: stays });

  expect(shown(booked)).toMatchObject({ item: { type: "stay", state: "pick", plans: [{ date: "2027-01-02", confirmed: true, ref: "KX42" }] } });
  expect(shown(lost)).toMatchObject({ item: { type: "stay", trashed: true, votes: { [one.id]: "want" } } });
  expect(shown(dropped)).toMatchObject({ item: { type: "stay", trashed: true, votes: { [one.id]: "no" } } });
  expect(shown(copy)).toMatchObject({ item: { name: "Casa", trashed: true } });
  expect(days().days.map(day => day.rows.length)).toEqual(before.map(day => day.rows.length));
  // Nobody is still deciding on what was deleted, and nothing looks it up or finds it by name.
  expect(days().waiting).toEqual([]);
  expect(dueItems(store, 9).map(({ id }) => id)).toEqual([booked]);
  expect(knownItem(store, { name: "Loft" })).toBeUndefined();

  // Bringing one back puts it on a list for its kind, if there is one.
  const hotels = run(bot, { op: "add-list", name: "Hotels", kind: "several", type: "stay" })[0].list!;
  run(one, { op: "set-trashed", item: lost, trashed: false });
  expect(shown(lost)).toMatchObject({ list: { id: hotels }, item: { key: "loft", votes: { [one.id]: "want" } } });
  expect(shown(lost)!.item.trashed).toBeUndefined();
});

test("Restoring a list brings back only the items nobody has moved elsewhere since", () => {
  const { store, one, bot, run, runAsAdmin } = workspace();
  const [sights, food] = ["Sights", "Food"].map(name => run(bot, { op: "add-list", name, kind: "several" })[0].list!);
  const [museum, market, canal] = ["Museum", "Market", "Canal"].map(name => run(bot, { op: "add-item", list: sights, name })[0].item!);
  run(one, { op: "set-state", item: museum, state: "pick" }, { op: "set-trashed", item: canal, trashed: true });
  const undo = runAsAdmin(one, { op: "remove-list", list: sights })[0].undo!;
  run(one, { op: "move-item", item: market, list: food });
  run(one, { op: "undo", undo });
  expect(tripState(store, one.id).lists.map(({ id, items }) => [id, items.map(item => [item.id, item.state, !!item.trashed])])).toEqual([
    [sights, [[museum, "pick", false], [canal, "idea", true]]],
    [food, [[market, "idea", false]]],
  ]);
});

test("A deleted item that is brought back is found under its current link, and undo works when another item took its name", () => {
  const { store, one, bot, run, runAsAdmin } = workspace();
  const stays = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const add = (href: string) => run(bot, { op: "add-item", list: stays, name: "Casa", href })[0].item!;
  const casa = add("https://stay.test/1");
  run(one, { op: "remove-item", item: casa });
  run(one, { op: "edit-item", item: casa, href: "https://stay.test/2" }, { op: "set-trashed", item: casa, trashed: false });
  expect(add("https://stay.test/2")).toBe(casa);

  // Two bookings with one name, each from its own deleted list, end up side by side on the itinerary.
  const booked = ["Rome", "Oslo"].map(name => {
    const list = run(bot, { op: "add-list", name, kind: "several" })[0].list!;
    const { item } = run(bot, { op: "schedule", add: { list, name: "Tour" }, date: "2027-01-02" })[0];
    runAsAdmin(one, { op: "remove-list", list });
    return item!;
  });
  for (const item of booked) {
    const undo = run(one, { op: "remove-item", item })[0].undo!;
    run(one, { op: "undo", undo });
    expect(findItem(tripState(store, one.id), item)?.item).toMatchObject({ id: item, plans: [{ date: "2027-01-02" }] });
  }
});

test("Restoring a list deleted with its plans brings back each booking except one that was replaced since", () => {
  const { store, one, bot, run, runAsAdmin } = workspace();
  const list = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const item = run(bot, { op: "add-item", list, name: "Casa" })[0].item!;
  const undo = runAsAdmin(one, { op: "remove-list", list })[0].undo!;
  const old = { id: "old", item, times: '{"date":"2027-01-02","end":"2027-01-05"}', confirmed: 1, ref: null, author: bot.id, at: 1 };
  store.sql("UPDATE archive SET payload=json_set(payload,'$.plans',json(?)) WHERE id=?", JSON.stringify([old, { ...old, id: "later", times: '{"date":"2027-01-10","end":"2027-01-12"}' }]), undo);
  const { plan } = run(bot, { op: "schedule", item, date: "2027-01-02", end: "2027-01-05" })[0];
  run(one, { op: "undo", undo });
  expect(findItem(tripState(store, one.id), item)?.item.plans?.map(({ id }) => id)).toEqual([plan!, "later"]);
});

test("Merging two items folds votes, plans and missing fields into the survivor without overwriting existing ones", () => {
  const { store, one, two, bot, run } = workspace();
  const stays = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const keep = run(bot, { op: "add-item", list: stays, name: "Casa Roma", key: "casa-10n", price: 752, currency: "USD" })[0].item!;
  const dup = run(bot, {
    op: "add-item", list: stays, name: "Casa Roma (6n)", key: "casa-6n", price: 882, currency: "USD",
    place: "Roma Norte", note: "Sunny patio", details: { bedrooms: 2 },
  })[0].item!;
  run(one, { op: "vote", item: keep, level: "must" });
  run(one, { op: "vote", item: dup, level: "willing" });
  run(two, { op: "vote", item: dup, level: "want" });
  run(bot, { op: "schedule", item: dup, date: "2027-01-02", end: "2027-01-08" });

  run(bot, { op: "merge-items", from: dup, into: keep });
  const trip = tripState(store, one.id);
  expect(trip.lists[0].items).toHaveLength(1);
  expect(trip.lists[0].items[0]).toMatchObject({
    id: keep,
    price: 752,
    place: "Roma Norte",
    note: "Sunny patio",
    details: { bedrooms: 2 },
    // Survivor's vote wins for `one`; `two`'s vote transfers over.
    votes: { [one.id]: "must", [two.id]: "want" },
    plans: [{ date: "2027-01-02", end: "2027-01-08" }],
  });
  expect(logText(trip.listLog![0])).toBe("merged Casa Roma (6n) into Casa Roma");
});

test("Human field edits are recorded in list history and cannot be overwritten by an agent without an explicit override", () => {
  const { store, one, bot, run } = workspace();
  const stays = run(bot, { op: "add-list", name: "Stays", kind: "one", type: "stay" })[0].list!;
  const casa = run(bot, { op: "add-item", list: stays, name: "Casa Roma", key: "casa", price: 997, currency: "USD" })[0].item!;

  run(one, { op: "edit-item", item: casa, price: 940, currency: "USD" });
  const afterHuman = tripState(store, one.id);
  expect(afterHuman.lists[0].items[0].manualFields).toEqual(["price"]);
  expect(logText(afterHuman.listLog![0])).toBe("edited Casa Roma (price $997 → $940)");

  // An agent may still enrich other fields or re-send the same value.
  run(bot, { op: "edit-item", item: casa, price: 940, note: "Verified checkout" });
  expect(tripState(store, one.id).lists[0].items[0]).toMatchObject({ price: 940, note: "Verified checkout" });

  // Changing a human-edited field fails with 409 unless override: true is passed.
  expect(() => run(bot, { op: "edit-item", item: casa, price: 999 })).toThrow('manually edited price ($940)');
  expect(() => run(bot, { op: "add-item", list: stays, name: "Casa Roma", key: "casa", price: 999, currency: "USD" })).toThrow('manually edited price ($940)');
  expect(tripState(store, one.id).lists[0].items[0].price).toBe(940);

  run(bot, { op: "edit-item", item: casa, price: 950, override: true });
  expect(tripState(store, one.id).lists[0].items[0].price).toBe(950);
  expect(tripState(store, one.id).lists[0].items[0].manualFields).toBeUndefined();
});

test("A manual price component protects the entire quote and a new room loses its old lookup identity", () => {
  const { store, bot, one, run, list, items } = workspace();
  const item = run(bot, { op: "add-item", list: list("one"), name: "Cottage", href: "https://www.airbnb.com/rooms/42" })[0].item!;
  const priceFor = { from: "2027-01-01", to: "2027-01-04", guests: 2 };
  const quote = { fields: { origin: "airbnb:42", priceFor, price: 480, currency: "USD" }, photos: [] };
  fill(store, item, quote);
  run(one, { op: "edit-item", item, currency: "EUR", pricePerPerson: 250 });
  fill(store, item, { ...quote, fields: { ...quote.fields, price: 600 } });
  expect(items()[0]).toMatchObject({ currency: "EUR", pricePerPerson: 250, price: 480 });
  const href = "https://www.airbnb.com/rooms/43";
  run(one, { op: "edit-item", item, href });
  expect(items()[0].origin).toBeUndefined();
  expect(items()[0].priceFor).toBeUndefined();
  expect(dueItems(store, 1)).toMatchObject([{ id: item, href }]);
});

test("Scheduling a place without a photo retries its missed map lookup once", () => {
  let time = 1000;
  const { store, one, run, list } = workspace(() => time);
  const href = "https://maps.google.com/maps?cid=42";
  const item = run(one, { op: "add-item", list: list("several"), name: "Sunrise flight", href })[0].item!;
  fill(store, item, null);
  expect(dueItems(store, 1)).toEqual([]);
  time++;
  run(one, { op: "schedule", item, date: "2027-01-05", confirmed: true });
  expect(dueItems(store, 1)).toMatchObject([{ id: item, href }]);
  fill(store, item, null);
  expect(dueItems(store, 1)).toEqual([]);
});

test("Editing a resolved map link retires the previous short link as a lookup source", () => {
  const { store, one, run, list } = workspace();
  const href = "https://maps.app.goo.gl/old-park", mapsUrl = "https://maps.google.com/?cid=2";
  const item = run(one, { op: "add-item", name: "Park", list: list("one"), href })[0].item!;
  fill(store, item, { fields: { origin: "google:old", mapsUrl: "https://maps.google.com/?cid=1" }, photos: [] });
  run(one, { op: "edit-item", item, mapsUrl });
  expect(dueItems(store, 1)[0].href).toBe(mapsUrl);
  expect(knownItem(store, { href })).toBeUndefined();
});

test("Copying a stay link with different tracking parameters preserves its quoted price", () => {
  const { store, one, run, list, items } = workspace();
  const href = "https://www.airbnb.com/rooms/42?check_in=2027-01-11&check_out=2027-01-15&adults=3";
  const add = { op: "add-item", name: "Cottage", list: list("one"), href };
  const item = run(one, add)[0].item!;
  const priceFor = { from: "2027-01-11", to: "2027-01-15", guests: 3 };
  fill(store, item, { fields: { origin: "airbnb:42", price: 1200, priceFor, currency: "USD" }, photos: [] });
  expect(run(one, { ...add, href: href + "&ref=copy" })[0].item).toBe(item);
  expect(items()[0]).toMatchObject({ price: 1200, priceFor });
});

test("Another listing takes nothing over from the last one except what a person typed", () => {
  const { store, bot, one, run, list, items } = workspace();
  const item = run(bot, { op: "add-item", list: list("one"), name: "Cottage", href: "https://www.airbnb.com/rooms/42" })[0].item!;
  fill(store, item, { fields: { origin: "airbnb:42", lat: 1, lng: 2, summary: "By the lake", rating: 4.9 }, photos: [] });
  run(one, { op: "edit-item", item, place: "Lakeside" });
  run(bot, { op: "edit-item", item, href: "https://www.airbnb.com/rooms/42?check_in=2027-01-11&check_out=2027-01-15&adults=3" });
  expect(items()[0]).toMatchObject({ lat: 1, summary: "By the lake", rating: 4.9 });
  run(bot, { op: "edit-item", item, href: "https://www.airbnb.com/rooms/43" });
  expect(items()[0]).toMatchObject({ place: "Lakeside" });
  for (const field of ["lat", "lng", "summary", "rating"]) expect(items()[0]).not.toHaveProperty(field);
});

test("Correcting where a place is moves its pin and keeps everything else known about it", () => {
  const { store, bot, one, run, list, items } = workspace();
  const href = "https://maps.app.goo.gl/old-park", facts = { rating: 4.6, summary: "By the river", photo: "https://a.example/1.jpg" };
  for (const more of [{ href }, {}]) {
    const item = run(bot, { op: "add-item", list: list("one"), name: "Park", key: JSON.stringify(more), price: 12, currency: "USD", ...more })[0].item!;
    fill(store, item, { fields: { origin: "google:park", mapsUrl: "https://maps.google.com/?cid=1", lat: 1, lng: 2, ...facts }, photos: [] });
    run(one, { op: "edit-item", item, place: "Riverside", mapsUrl: null, lat: null, lng: null });
    const saved = items().find(one => one.id === item)!;
    expect(saved).toMatchObject({ place: "Riverside", price: 12, ...facts });
    for (const field of ["lat", "lng", "mapsUrl", "href"]) expect(saved).not.toHaveProperty(field);
  }
});

test("A listing that turns out to be a stay gives its plan a night", () => {
  const { store, one, run } = workspace();
  const list = run(one, { op: "add-list", name: "Ideas", kind: "several" })[0].list!;
  const item = run(one, { op: "add-item", list, name: "Cottage", href: "https://www.airbnb.com/rooms/42" })[0].item!;
  run(one, { op: "schedule", item, date: "2027-01-11" });
  fill(store, item, { type: "stay", fields: { origin: "airbnb:42" }, photos: [] });
  const saved = tripState(store, one.id).lists.flatMap(list => list.items).find(entry => entry.id === item)!;
  expect(saved).toMatchObject({ type: "stay", plans: [{ date: "2027-01-11", end: "2027-01-12" }] });
});

test("A place added by its name alone is looked up, and a task never is", () => {
  const { store, one, run } = workspace();
  const [places, tasks] = (["place", "task"] as const).map(type => run(one, { op: "add-list", name: type, kind: "several", type })[0].list!);
  const item = run(one, { op: "add-item", list: places, name: "Old Market" })[0].item!;
  run(one, { op: "add-item", list: tasks, name: "Buy a map" });
  expect(dueItems(store, 9).map(({ id }) => id)).toEqual([item]);
});

test("Merging what people kept into a suggestion keeps it", () => {
  const { store, bot, one, run, list, items } = workspace();
  const id = "0123456789abcdef";
  const item = run(one, { op: "add-item", list: list("one"), name: "Park" })[0].item!;
  suggest(store, bot, { id, name: "Green Park", list: list("one"), found: null });
  run(one, { op: "merge-items", from: item, into: id });
  expect(items()).toHaveLength(1);
  expect(items()[0].suggested).toBeUndefined();
});

test("Another zone on something confirmed takes an override, also when its place gave it the first one", () => {
  const { bot, run, list } = workspace();
  const item = run(bot, { op: "add-item", list: list("several"), name: "Opera", lat: 35.68, lng: 139.76 })[0].item!;
  const { plan } = run(bot, { op: "schedule", item, date: "2027-01-05", time: "19:00", confirmed: true })[0];
  run(bot, { op: "edit-plan", plan, zone: "Asia/Tokyo" });
  expect(() => run(bot, { op: "edit-plan", plan, zone: "America/New_York" })).toThrow("Opera is booked");
});

test("Merging two things keeps everything attached to either", () => {
  const { bot, run, list, items } = workspace(), sights = list("several");
  const [into, from] = ["Tower", "The tower"].map(name => {
    const item = run(bot, { op: "add-item", list: sights, name })[0].item!;
    run(bot, { op: "attach", item, refs: Array.from({ length: 15 }, (_, i) => ({ href: `https://example.com/${name.length}/${i}` })) });
    return item;
  });
  run(bot, { op: "merge-items", from, into });
  expect(items()[0].refs).toHaveLength(30);
});

test("A stay saved before keys named its dates is found again by its link", () => {
  const { store, bot, run, list, items } = workspace();
  const href = "https://www.airbnb.com/rooms/42?check_in=2027-01-11&check_out=2027-01-15&adults=3";
  const add = { op: "add-item", name: "Cottage", list: list("one"), href };
  const item = run(bot, add)[0].item!;
  store.sql("UPDATE list_items SET key=? WHERE id=?", href, item);
  expect(run(bot, add)[0].item).toBe(item);
  expect(items()).toHaveLength(1);
});

test("An item keeps what is attached to it, live from its message, and a file outlives the message it came from", () => {
  const { store, one, bot, run, items } = workspace();
  const channel = store.createChannel("trip", "");
  const file = { key: "11111111-1111-4111-8111-111111111111", name: "Boarding pass.pdf", size: 10, type: "application/pdf" };
  const { seq } = store.post({ author: one.id, clientId: "a", channel, text: "Booked!", at: 1, origin: "human", files: [file] });
  const list = run(bot, { op: "add-list", name: "Travel", kind: "several" })[0].list!;
  const item = run(bot, { op: "add-item", list, name: "Flight" })[0].item!;
  run(bot, { op: "schedule", item, date: "2027-01-02", refs: [{ message: seq }, { message: seq, file: file.name, label: "Boarding pass" }] });
  // Once more under another name is the same attachment.
  run(bot, { op: "attach", item, refs: [{ message: seq, file: file.key, label: "Seat 4A" }] });
  expect(items()[0].refs).toEqual([{ message: seq }, { message: seq, file, label: "Seat 4A" }]);
  expect(tripState(store, one.id).messages?.map(message => message.text)).toEqual(["Booked!"]);
  expect(() => run(bot, { op: "attach", item, refs: [{ message: seq, file: "Other.pdf" }] })).toThrow("It has Boarding pass.pdf");

  store.edit(one.id, seq, null);
  expect(tripState(store, one.id).messages).toBeUndefined();
  store.sql("DELETE FROM archive");
  expect(store.archive.unused([file.key])).toEqual([]);
  run(one, { op: "detach", item, ref: `file:${file.key}` });
  // The archive still has it, so it can come back.
  expect(store.archive.unused([file.key])).toEqual([]);
  store.sql("DELETE FROM archive");
  expect(store.archive.unused([file.key])).toEqual([file.key]);
});

test("The itinerary knows the time zone of its places, and a plan keeps its notes when it moves", () => {
  const { store, one, bot, run, items } = workspace();
  const list = run(bot, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const item = run(bot, { op: "add-item", list, name: "Castle", lat: 38.7139, lng: -9.1335 })[0].item!;
  const { plan } = run(bot, { op: "schedule", item, date: "2027-01-02", time: "10:00", info: "Meet at the gate.", zone: "Atlantic/Azores" })[0];
  expect([items()[0].zone, tripState(store, one.id).zone]).toEqual(["Europe/Lisbon", "Europe/Lisbon"]);
  run(one, { op: "edit-plan", plan, date: "2027-01-03", zone: null });
  expect(items()[0].plans).toMatchObject([{ date: "2027-01-03", time: "10:00", info: "Meet at the gate." }]);
  expect(items()[0].plans![0].zone).toBeUndefined();
  run(one, { op: "edit-item", item, type: "stay" });
  expect(items()[0].plans).toMatchObject([{ end: "2027-01-04", info: "Meet at the gate." }]);
  expect(() => run(bot, { op: "edit-plan", plan, zone: "Mars/Base" })).toThrow("IANA");
});

test("Trashing an item moves it to the dumpster without losing votes, clears its pick, and list layout and compact descriptions persist", () => {
  const { store, one, run } = workspace();
  const listId = run(one, { op: "add-list", name: "Stays", kind: "one", type: "stay", layout: "rows" })[0].list!;
  const itemId = run(one, {
    op: "add-item",
    list: listId,
    name: "Condesa Loft",
    compactDescription: "Sunny 3BR loft on Amsterdam Ave.",
  })[0].item!;
  run(one, { op: "vote", item: itemId, level: "want" }, { op: "set-state", item: itemId, state: "pick" });
  run(one, { op: "schedule", item: itemId, date: "2027-01-02", end: "2027-01-04" });
  expect(itinerary(tripState(store, one.id)).stays).toHaveLength(1);
  run(one, { op: "set-trashed", item: itemId, trashed: true });
  const trashedTrip = tripState(store, one.id);
  const trashedList = trashedTrip.lists.find(l => l.id === listId)!;
  expect(trashedList.layout).toBe("rows");
  expect(itinerary(trashedTrip).stays).toHaveLength(0);
  expect(trashedList.items[0]).toMatchObject({
    trashed: true,
    state: "idea",
    compactDescription: "Sunny 3BR loft on Amsterdam Ave.",
    votes: { [one.id]: "want" },
  });
  // Voting on a dumpster item updates the vote without restoring it from the dumpster.
  run(one, { op: "vote", item: itemId, level: "no" });
  expect(tripState(store, one.id).lists.find(l => l.id === listId)!.items[0]).toMatchObject({
    trashed: true,
    votes: { [one.id]: "no" },
  });
  run(one, { op: "set-trashed", item: itemId, trashed: false });
  const restoredTrip = tripState(store, one.id);
  const restored = restoredTrip.lists.find(l => l.id === listId)!.items[0];
  expect(restored.trashed).toBeUndefined();
  expect(restored.votes).toEqual({ [one.id]: "no" });
  expect(itinerary(restoredTrip).stays).toHaveLength(1);
  // Re-adding a trashed item via add-item also restores it from the dumpster.
  run(one, { op: "set-trashed", item: itemId, trashed: true });
  expect(tripState(store, one.id).lists.find(l => l.id === listId)!.items[0].trashed).toBe(true);
  run(one, { op: "add-item", list: listId, name: "Condesa Loft" });
  expect(tripState(store, one.id).lists.find(l => l.id === listId)!.items[0].trashed).toBeUndefined();
  // Swapping an item's link to another listing clears its old compactDescription.
  run(one, { op: "edit-item", item: itemId, href: "https://www.airbnb.com/rooms/111" });
  run(one, { op: "edit-item", item: itemId, href: "https://www.airbnb.com/rooms/222" });
  expect(tripState(store, one.id).lists.find(l => l.id === listId)!.items[0].compactDescription).toBeUndefined();
  run(one, { op: "edit-list", list: listId, layout: "cards" });
  expect(tripState(store, one.id).lists.find(l => l.id === listId)!.layout).toBeUndefined();
});

test("Discussion counts include older messages once each and exclude attachments and deleted messages", () => {
  const { store, one, run, list, items } = workspace();
  const channel = store.createChannel("trip", "");
  const item = run(one, { op: "add-item", list: list("several"), name: "Tea" })[0].item!;
  const link = `[Tea](?item=${item})`;
  let n = 0;
  const post = (text: string) => store.post({ author: one.id, clientId: String(++n), channel, text, at: n, origin: "human", files: [] }).seq;
  const attached = post(link);
  run(one, { op: "schedule", item, date: "2027-04-17", refs: [{ message: attached }] });
  const first = post(link + " " + link);
  const recent = [post(link), post(`/trip/-/itinerary/${item}`), post(link)];
  for (let i = 0; i < 55; i++) post("Unrelated");
  expect(items()[0].discussion?.count).toBe(4);
  expect(items()[0].discussion?.recent.map(message => message.seq)).toEqual(recent.reverse());
  store.edit(one.id, first, null);
  expect(items()[0].discussion?.count).toBe(3);
});

test("A proposal changes nothing on the itinerary until someone accepts it", () => {
  const { store, one, two, bot, run } = workspace();
  const view = () => itinerary(tripState(store, one.id));
  const plans = () => tripState(store, one.id).unlisted!.flatMap(item => (item.plans ?? []).map(plan => `${item.name} ${plan.date} ${plan.time ?? ""}`.trim()));
  const [{ plan: museum }, { plan: dinner }] = run(one, { op: "schedule", add: { name: "Museum" }, date: "2027-01-05", time: "10:00", endTime: "12:00" }, { op: "schedule", add: { name: "Dinner" }, date: "2027-01-05" });
  const [{ proposal: added }, { proposal: moved }, { proposal: gone }] = run(bot,
    { op: "propose", add: { name: "Market" }, date: "2027-01-06", note: "Only open that day" },
    { op: "propose", plan: museum, date: "2027-01-07" }, { op: "propose", plan: dinner, remove: true });
  expect(plans()).toEqual(["Museum 2027-01-05 10:00", "Dinner 2027-01-05"]);
  expect(view().total).toBe(2);
  // The move keeps its hours, as it does for a plan itself.
  expect(view().proposed.map(({ kind, entry }) => [kind, entry.item.name, entry.plan.date, entry.plan.endTime])).toEqual([
    ["remove", "Dinner", "2027-01-05", undefined], ["add", "Market", "2027-01-06", undefined], ["move", "Museum", "2027-01-07", "12:00"],
  ]);
  // Another idea for the same thing replaces the first instead of standing beside it.
  const [{ proposal: later }] = run(bot, { op: "propose", plan: museum, date: "2027-01-08" });
  expect(view().proposed).toHaveLength(3);
  expect(() => run(two, { op: "accept", proposals: [moved] })).toThrow("changed");
  run(two, { op: "accept", proposals: [added, later, gone] });
  expect(plans()).toEqual(["Museum 2027-01-08 10:00", "Market 2027-01-06"]);
  expect(view().proposed).toEqual([]);
  expect(() => run(one, { op: "accept", proposals: [added] })).toThrow("already accepted");
});

test("Accepting a change to something confirmed takes the same deliberate yes as making it", () => {
  const { store, one, bot, run } = workspace();
  const [{ plan }] = run(one, { op: "schedule", add: { name: "Balloon" }, date: "2027-01-05", confirmed: true, ref: "AB12" });
  const [{ proposal }] = run(bot, { op: "propose", plan, date: "2027-01-07" });
  expect(() => run(one, { op: "accept", proposals: [proposal] })).toThrow("under AB12");
  run(one, { op: "accept", proposals: [proposal], override: true });
  expect(tripState(store, one.id).unlisted![0].plans).toMatchObject([{ id: plan, date: "2027-01-07", confirmed: true, ref: "AB12" }]);
});

test("Accepting one proposal answers no other one", () => {
  const { store, one, two, bot, run } = workspace();
  const propose = (who: Member, name: string, date: string, option?: string) => run(who, { op: "propose", add: { name }, date, ...(option && { option }) })[0].proposal!;
  const deer = propose(bot, "Deer park", "2027-01-08", "Nara");
  propose(bot, "Market", "2027-01-09", "Nara");
  propose(bot, "Harbour walk", "2027-01-08", "Kobe");
  propose(two, "Beach", "2027-01-08");
  run(one, { op: "accept", proposals: [deer] });
  expect(tripState(store, one.id).proposals!.map(({ item }) => findItem(tripState(store, one.id), item)!.item.name)).toEqual(["Market", "Harbour walk", "Beach"]);
  expect(itinerary(tripState(store, one.id)).total).toBe(1);
});

test("Proposing something that is already saved leaves it as it is", () => {
  const { store, one, bot, run } = workspace();
  const [{ item }] = run(one, { op: "schedule", add: { name: "Old town", type: "activity", place: "Kyoto" }, date: "2027-01-05" });
  const saved = () => findItem(tripState(store, one.id), item!)!.item, before = saved();
  expect(run(bot, { op: "propose", add: { name: "old town", type: "stay", place: "Osaka" }, date: "2027-01-07" })[0].item).toBe(item);
  expect(saved()).toEqual(before);
});

test("A yes to a proposal never covers what it was changed into since", () => {
  const { store, one, bot, run } = workspace();
  const [{ plan }] = run(one, { op: "schedule", add: { name: "Balloon" }, date: "2027-01-05", confirmed: true });
  const [{ proposal }] = run(bot, { op: "propose", plan, date: "2027-01-07" });
  expect(run(bot, { op: "propose", proposal, note: "Less wind" })[0].proposal).toBe(proposal);
  run(bot, { op: "propose", plan, remove: true });
  expect(() => run(one, { op: "accept", proposals: [proposal], override: true })).toThrow("changed");
  expect(itinerary(tripState(store, one.id)).total).toBe(1);
});

test("Accepting one visit leaves another at a different hour of the same day waiting", () => {
  const { store, one, two, bot, run } = workspace();
  const [{ item, proposal: breakfast }] = run(bot, { op: "propose", add: { name: "Cafe" }, date: "2027-01-06", time: "08:00" });
  const [{ proposal: tea }] = run(two, { op: "propose", item, date: "2027-01-06", time: "16:00" });
  run(one, { op: "dismiss", proposals: [tea] });
  run(one, { op: "accept", proposals: [breakfast] });
  run(one, { op: "dismiss", proposals: [tea], undo: true });
  run(one, { op: "accept", proposals: [tea] });
  expect(findItem(tripState(store, one.id), item!)!.item.plans!.map(({ time }) => time)).toEqual(["08:00", "16:00"]);
});

test("A proposal to add something that gets planned becomes a change to that plan", () => {
  const { store, one, two, bot, run } = workspace();
  const waiting = () => tripState(store, one.id).proposals ?? [];
  const [{ item, proposal }] = run(bot, { op: "propose", add: { name: "Cafe" }, date: "2027-01-06", time: "08:00", endTime: "09:30" });
  run(two, { op: "propose", item, date: "2027-01-06" });
  const [{ plan }] = run(one, { op: "schedule", item, date: "2027-01-06", confirmed: true });
  // The other one only asked for that day, which it has now.
  expect(waiting()).toMatchObject([{ plan, times: { time: "08:00", endTime: "09:30" }, by: bot.id }]);
  expect(() => run(one, { op: "accept", proposals: [proposal], override: true })).toThrow("changed");
  const [{ proposal: later }] = run(bot, { op: "propose", proposal: waiting()[0].id, time: "09:00" });
  expect(() => run(one, { op: "accept", proposals: [later] })).toThrow("Cafe");
  run(one, { op: "accept", proposals: [later], override: true });
  expect(findItem(tripState(store, one.id), item!)!.item.plans).toMatchObject([{ id: plan, time: "09:00", endTime: "10:30", confirmed: true }]);
});

test("Something planned for a day takes over one proposed visit, and the others stay visits of their own", () => {
  const { store, one, bot, run } = workspace();
  const [{ item }] = run(bot, { op: "propose", add: { name: "Bikes" }, date: "2027-01-06", time: "08:00", note: "Pick up" });
  run(bot, { op: "propose", item, date: "2027-01-06", time: "16:00", note: "Return" });
  const [{ plan }] = run(one, { op: "schedule", item, date: "2027-01-06" });
  run(one, { op: "edit-plan", plan, info: "Bring a passport" });
  const back = tripState(store, one.id).proposals!.find(({ note }) => note === "Return")!;
  run(bot, { op: "propose", proposal: back.id, time: "17:00" }, { op: "propose", item, date: "2027-01-06", time: "20:00" });
  run(one, { op: "accept", proposals: tripState(store, one.id).proposals!.map(({ id }) => id) });
  expect(findItem(tripState(store, one.id), item!)!.item.plans!.map(({ time }) => time)).toEqual(["08:00", "17:00", "20:00"]);
});

test("Undoing a dismissal brings back everything that still can, whatever was planned since", () => {
  const { store, one, two, bot, run } = workspace();
  const [museum, castle, gone] = ["Museum", "Castle", "Tower"].map(name => run(bot, { op: "propose", add: { name }, date: "2027-01-06", time: "10:00", endTime: "11:00" })[0]);
  const proposals = [museum, castle, gone].map(({ proposal }) => proposal);
  run(one, { op: "dismiss", proposals });
  const [{ plan }] = run(two, { op: "schedule", item: museum.item, date: "2027-01-06", time: "10:00", endTime: "12:00" });
  run(two, { op: "schedule", item: gone.item, date: "2027-01-06", time: "10:00", endTime: "11:00" });
  expect(tripState(store, one.id).proposals).toBeUndefined();
  run(one, { op: "dismiss", proposals, undo: true });
  expect(tripState(store, one.id).proposals!.map(({ item, plan }) => [item, plan])).toEqual([[museum.item!, plan!], [castle.item!, undefined]]);
});

test("Accepting several proposals asks about every booking they would change", () => {
  const { store, one, bot, run } = workspace();
  for (const name of ["Museum", "Food tour"]) {
    const [{ item }] = run(bot, { op: "propose", add: { name }, date: "2027-01-06", time: "10:00" });
    run(one, { op: "schedule", item, date: "2027-01-06", confirmed: true });
  }
  expect(() => run(one, { op: "accept", proposals: tripState(store, one.id).proposals!.map(({ id }) => id) })).toThrow(/Museum.*Food tour/);
});

test("A yes to changing one booking never reaches another that took its place", () => {
  const { store, one, two, bot, run } = workspace();
  const book = (ref: string) => run(two, { op: "schedule", add: { name: "Museum" }, date: "2027-01-06", time: "10:00", endTime: "12:00", confirmed: true, ref })[0];
  const [{ item }] = run(bot, { op: "propose", add: { name: "Museum" }, date: "2027-01-06", time: "10:00", endTime: "11:30" });
  const { plan } = book("EARLY"), [{ id }] = tripState(store, one.id).proposals!;
  run(two, { op: "remove-plan", plan, override: true });
  book("NEW");
  expect(() => run(one, { op: "accept", proposals: [id], override: true })).toThrow("changed");
  expect(findItem(tripState(store, one.id), item!)!.item.plans).toMatchObject([{ ref: "NEW", endTime: "12:00" }]);
});

test("Accepting a proposal never replaces what someone wrote about the plan since", () => {
  const { store, one, bot, run } = workspace();
  const [{ item, proposal }] = run(bot, { op: "propose", add: { name: "Loft", type: "stay" }, date: "2027-01-06", end: "2027-01-08" });
  const [{ plan }] = run(one, { op: "schedule", item, date: "2027-01-06", end: "2027-01-08", info: "Meet at reception" });
  const [{ proposal: moved }] = run(bot, { op: "propose", plan, date: "2027-01-07" });
  run(one, { op: "edit-plan", plan, info: "Keys are in the locker" });
  expect(() => run(one, { op: "accept", proposals: [proposal] })).toThrow("accepted");
  run(one, { op: "accept", proposals: [moved] });
  expect(findItem(tripState(store, one.id), item!)!.item.plans).toMatchObject([{ info: "Keys are in the locker" }]);
});

test("The same hours in another time zone are another proposal", () => {
  const { store, one, two, bot, run } = workspace();
  const times = { date: "2027-01-06", time: "08:00", endTime: "10:00", endZone: "Europe/Rome" };
  const [{ item, proposal }] = run(bot, { op: "propose", add: { name: "Transfer", type: "travel" }, ...times, zone: "Europe/Rome" });
  run(two, { op: "propose", item, ...times, zone: "Europe/London" });
  run(one, { op: "accept", proposals: [proposal] });
  expect(tripState(store, one.id).proposals).toMatchObject([{ by: two.id, times: { zone: "Europe/London" } }]);
});

test("Undoing a merge gives back what was proposed for each item", () => {
  const { store, one, bot, run } = workspace();
  const [{ item: lunch, plan }] = run(one, { op: "schedule", add: { name: "Lunch" }, date: "2027-01-05" });
  const [{ item: dinner }] = run(one, { op: "schedule", add: { name: "Dinner" }, date: "2027-01-06" });
  run(bot, { op: "propose", plan, date: "2027-01-07" }, { op: "propose", item: lunch, date: "2027-01-08" }, { op: "propose", item: dinner, date: "2027-01-09" });
  run(one, { op: "merge-items", from: lunch, into: dinner });
  restoreTrip(store, one, store.archive.entry(store.archive.list({ kinds: ["item"], op: "merge", limit: 1 })[0].id));
  expect(tripState(store, one.id).proposals!.map(({ item }) => item)).toEqual([lunch!, lunch!, dinner!]);
});

test("Merging something proposed into what is planned then leaves one visit, until the merge is undone", () => {
  const { store, one, bot, run } = workspace();
  const date = "2027-01-05", time = "10:00";
  const [{ item: idea, proposal: same }] = run(bot, { op: "propose", add: { name: "Art museum" }, date, time, note: "Quiet then" });
  const [{ item: into, plan }] = run(one, { op: "schedule", add: { name: "Museum" }, date, time });
  const [{ proposal: other }] = run(one, { op: "propose", item: idea, date, time, endTime: "12:00" });
  run(one, { op: "merge-items", from: idea, into });
  expect(tripState(store, one.id).proposals).toMatchObject([{ item: into, plan, times: { endTime: "12:00" } }]);
  restoreTrip(store, one, store.archive.entry(store.archive.list({ kinds: ["item"], op: "merge", limit: 1 })[0].id));
  const back = tripState(store, one.id).proposals!;
  expect(back).toHaveLength(2);
  expect(back.find(({ id }) => id === same)).toMatchObject({ item: idea, note: "Quiet then" });
  expect(back.find(({ id }) => id === other)).toMatchObject({ item: idea, times: { endTime: "12:00" } });
  expect(back.some(({ plan }) => plan)).toBe(false);
});

test("Undoing a merge keeps what people decided about its proposals since", () => {
  const { store, one, bot, run } = workspace();
  const date = "2027-01-05", time = "10:00";
  const [{ item: idea, proposal: dropped }] = run(bot, { op: "propose", add: { name: "Art museum" }, date, time, endTime: "11:00" });
  const [{ proposal: kept }] = run(one, { op: "propose", item: idea, date, time, endTime: "12:00", note: "Quiet then" });
  const [{ item: into }] = run(one, { op: "schedule", add: { name: "Museum" }, date, time });
  run(one, { op: "merge-items", from: idea, into });
  const [first, second] = tripState(store, one.id).proposals!;
  run(one, { op: "dismiss", proposals: [first.id] }, { op: "propose", proposal: second.id, note: "Free entry" });
  restoreTrip(store, one, store.archive.entry(store.archive.list({ kinds: ["item"], op: "merge", limit: 1 })[0].id));
  const [back, ...others] = tripState(store, one.id).proposals!;
  expect(others).toEqual([]);
  expect(back).toMatchObject({ id: kept, item: idea, note: "Free entry" });
  expect(back.plan).toBeUndefined();
  expect(proposalsOf(store, true)).toMatchObject([{ id: dropped, item: idea }]);
});

test("A proposal can't be moved onto a visit that is already planned", () => {
  const { one, bot, run } = workspace();
  const [{ item, proposal }] = run(bot, { op: "propose", add: { name: "Hotel", type: "stay" }, date: "2027-01-10", end: "2027-01-13", time: "15:00" });
  run(one, { op: "schedule", item, date: "2027-01-05", end: "2027-01-08", confirmed: true });
  expect(() => run(bot, { op: "propose", proposal, date: "2027-01-05", end: "2027-01-08" })).toThrow("already on the itinerary");
});

test("A place someone only suggests doesn't change what time it is on the trip", () => {
  const { store, one, bot, run } = workspace();
  const list = run(one, { op: "add-list", name: "Food", kind: "several", type: "food" })[0].list!;
  run(one, { op: "add-item", list, name: "Diner", lat: 41.88, lng: -87.63 });
  for (const name of ["Shrine", "Market"]) run(bot, { op: "propose", add: { name, lat: 35.68, lng: 139.77 }, date: "2027-01-06" });
  expect(tripState(store, one.id).zone).toBe("America/Chicago");
});

test("A proposed move is done once the plan is already there", () => {
  const { store, one, bot, run } = workspace();
  const waiting = () => (tripState(store, one.id).proposals ?? []).map(({ id }) => id);
  const [{ plan }] = run(one, { op: "schedule", add: { name: "Lunch" }, date: "2027-01-06", time: "12:00" });
  const [{ proposal: open }] = run(bot, { op: "propose", plan, time: null });
  const [{ proposal: later }] = run(one, { op: "propose", plan, time: "13:00" });
  run(one, { op: "dismiss", proposals: [later] }, { op: "edit-plan", plan, time: "13:00" }, { op: "dismiss", proposals: [later], undo: true });
  expect(waiting()).toEqual([open!]);
  run(one, { op: "edit-plan", plan, time: null });
  expect(waiting()).toEqual([]);
});

test("Another time zone is a change people can propose", () => {
  const { store, one, bot, run } = workspace();
  const [{ item, plan }] = run(one, { op: "schedule", add: { name: "Transfer", type: "travel" }, date: "2027-01-05", time: "10:00", endTime: "14:00", zone: "Europe/Rome", endZone: "Europe/Rome" });
  const [{ proposal }] = run(bot, { op: "propose", plan, zone: "Europe/London" });
  run(one, { op: "accept", proposals: [proposal] });
  expect(findItem(tripState(store, one.id), item!)!.item.plans).toMatchObject([{ time: "10:00", zone: "Europe/London", endZone: "Europe/Rome" }]);
});

test("Something proposed for a list is only added once someone accepts it", () => {
  const { store, one, bot, run } = workspace();
  const list = run(one, { op: "add-list", name: "Sights", kind: "several" })[0].list!;
  const added = () => tripState(store, one.id).listLog!.filter(({ action }) => action === "add").map(({ by }) => by);
  const [{ proposal }] = run(bot, { op: "propose", add: { name: "Tower", list }, date: "2027-01-06" });
  expect(added()).toEqual([]);
  const [{ proposal: again }] = run(bot, { op: "propose", item: findItem(tripState(store, one.id), tripState(store, one.id).proposals![0].item)!.item.id, date: "2027-01-07" });
  run(one, { op: "accept", proposals: [proposal, again] });
  expect(added()).toEqual([one.id]);
});

test("A proposed move can clear a time zone", () => {
  const { store, one, bot, run } = workspace();
  const [{ item, plan }] = run(one, { op: "schedule", add: { name: "Flight", type: "travel" }, date: "2027-01-05", time: "10:00", endTime: "14:00", zone: "Europe/Rome", endZone: "America/New_York" });
  const [{ proposal }] = run(bot, { op: "propose", plan, date: "2027-01-06", endZone: null });
  // The iPhone app can't tell a null from nothing at all.
  expect(tripState(store, one.id).proposals![0].times!.endZone).toBe("");
  run(one, { op: "accept", proposals: [proposal] });
  const [moved] = findItem(tripState(store, one.id), item!)!.item.plans!;
  expect(moved).toMatchObject({ date: "2027-01-06", zone: "Europe/Rome" });
  expect(moved.endZone).toBeUndefined();
});

test("What is proposed for a deleted item waits for it to come back", () => {
  const { store, one, bot, run } = workspace();
  const [{ item, proposal }] = run(bot, { op: "propose", add: { name: "Market" }, date: "2027-01-06" });
  const [{ undo }] = run(one, { op: "remove-item", item });
  expect(tripState(store, one.id).proposals).toBeUndefined();
  expect(() => run(one, { op: "accept", proposals: [proposal] })).toThrow("deleted");
  expect(() => run(bot, { op: "propose", item, date: "2027-01-07" })).toThrow("deleted");
  run(one, { op: "undo", undo });
  expect(tripState(store, one.id).proposals).toHaveLength(1);
});

test("A dismissed proposal can come back, and taking its plan off drops what was proposed for it", () => {
  const { store, one, bot, run } = workspace();
  const [{ plan }] = run(one, { op: "schedule", add: { name: "Museum" }, date: "2027-01-05" });
  const [{ proposal }] = run(bot, { op: "propose", plan, date: "2027-01-07" });
  run(one, { op: "dismiss", proposals: [proposal] });
  expect(tripState(store, one.id).proposals).toBeUndefined();
  run(one, { op: "dismiss", proposals: [proposal], undo: true });
  expect(tripState(store, one.id).proposals).toHaveLength(1);
  run(one, { op: "remove-plan", plan });
  expect(tripState(store, one.id).proposals).toBeUndefined();
});

test("A proposal keeps the message it names, or the one its agent was answering when there was only one, also when proposed again", () => {
  const { store, one, bot, run } = workspace();
  const channel = store.createChannel("trip", "");
  const say = (text: string) => store.post({ channel, author: one.id, origin: "human", clientId: text, text, files: [], at: 1000 }).seq;
  const asked = say("Ideas for Monday?"), other = say("The market is great");
  store.sql("INSERT INTO agent_progress(agent,channel,reply,triggerSeq,startedAt) VALUES(?,?,?,?,1000)", bot.id, channel, asked, asked);
  run(bot, { op: "propose", add: { name: "Museum" }, date: "2027-01-05" }, { op: "propose", add: { name: "Market" }, date: "2027-01-05", message: other });
  run(one, { op: "propose", add: { name: "Beach" }, date: "2027-01-05" });
  store.sql("INSERT INTO agent_progress(agent,channel,reply,triggerSeq,startedAt) VALUES(?,?,?,?,2000)", bot.id, channel, other, other);
  run(bot, { op: "propose", add: { name: "Tower" }, date: "2027-01-06" });
  run(bot, { op: "propose", add: { name: "Market" }, date: "2027-01-05", note: "Opens at eight" });
  const trip = tripState(store, one.id);
  expect(Object.fromEntries(trip.proposals!.map(({ item, message }) => [store.sql<{ name: string }>("SELECT name FROM list_items WHERE id=?", item)[0].name, message]))).toEqual({ Museum: asked, Market: other, Beach: undefined, Tower: undefined });
  expect(trip.messages!.map(({ text }) => text)).toEqual(["Ideas for Monday?", "The market is great"]);
});
