import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { htmlKeys } from "@repo/shared";
import { insertSpace, migrate, migrateSpaces, renameSpace, type SQL } from "./db.ts";

test("Existing workspace IDs keep their URLs across duplicate names, new workspaces and restarts", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  sql("CREATE TABLE spaces(id TEXT PRIMARY KEY, name TEXT)");
  sql("INSERT INTO spaces VALUES ('z','東京 Trip'), ('a','東京 Trip 2'), ('b','東京-TRIP')");
  migrateSpaces(sql);
  insertSpace(sql, { id: "c", name: "東京 trip!" });
  migrateSpaces(sql);
  expect(sql("SELECT id,name,slug FROM spaces ORDER BY rowid")).toEqual([
    { id: "z", name: "東京 Trip", slug: "東京-trip" },
    { id: "a", name: "東京 Trip 2", slug: "東京-trip-2" },
    { id: "b", name: "東京-TRIP", slug: "東京-trip-3" },
    { id: "c", name: "東京 trip!", slug: "東京-trip-4" },
  ]);
  db.close();
});

test("Renaming a workspace updates its slug, keeps old slugs as aliases, and lets another workspace reclaim them", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrateSpaces(sql);
  insertSpace(sql, { id: "a", name: "Trip" });
  insertSpace(sql, { id: "b", name: "Home" });

  // Cosmetic edits that yield the same base slug keep the URL without adding a suffix or alias.
  expect(renameSpace(sql, "a", "TRIP!")).toBe(true);
  expect(sql("SELECT slug FROM spaces WHERE id='a'")).toEqual([{ slug: "trip" }]);
  expect(sql("SELECT slug,space FROM space_aliases")).toEqual([]);

  // Renaming to a different slug keeps the previous slug as an alias.
  expect(renameSpace(sql, "a", "Trip 2025")).toBe(true);
  expect(sql("SELECT slug FROM spaces WHERE id='a'")).toEqual([{ slug: "trip-2025" }]);
  expect(sql("SELECT slug,space FROM space_aliases ORDER BY slug")).toEqual([{ slug: "trip", space: "a" }]);

  // Creating a new workspace with the old name reclaims the alias and drops it from the former owner.
  insertSpace(sql, { id: "c", name: "Trip" });
  expect(sql("SELECT id,slug FROM spaces ORDER BY id")).toEqual([
    { id: "a", slug: "trip-2025" },
    { id: "b", slug: "home" },
    { id: "c", slug: "trip" },
  ]);
  expect(sql("SELECT slug,space FROM space_aliases")).toEqual([]);

  // Colliding with an active workspace gets a suffix instead of overwriting it; reclaiming an alias via rename drops it too.
  expect(renameSpace(sql, "b", "Trip")).toBe(true);
  expect(renameSpace(sql, "a", "Home")).toBe(true);
  expect(sql("SELECT id,slug FROM spaces ORDER BY id")).toEqual([
    { id: "a", slug: "home" },
    { id: "b", slug: "trip-2" },
    { id: "c", slug: "trip" },
  ]);
  expect(sql("SELECT slug,space FROM space_aliases ORDER BY slug")).toEqual([{ slug: "trip-2025", space: "a" }]);
  db.close();
});

test("Adding space aliases backfills workspaces whose name and slug already diverged while keeping their old slugs working", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  sql("CREATE TABLE spaces(id TEXT PRIMARY KEY, name TEXT, slug TEXT NOT NULL, icon TEXT)");
  sql("INSERT INTO spaces VALUES ('a','Italy Trip','summer-plans',NULL), ('b','Home','home',NULL)");
  migrateSpaces(sql);
  migrateSpaces(sql);
  expect(sql("SELECT id,name,slug FROM spaces ORDER BY id")).toEqual([
    { id: "a", name: "Italy Trip", slug: "italy-trip" },
    { id: "b", name: "Home", slug: "home" },
  ]);
  expect(sql("SELECT slug,space FROM space_aliases ORDER BY slug")).toEqual([{ slug: "summer-plans", space: "a" }]);
  db.close();
});

test("Notification settings from before they were on by default keep what people chose, and everyone else gets the new defaults", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrate(sql);
  const old = (id: string, preferences: object) => sql(
    "INSERT INTO members(id,name,handle,kind,preferences) VALUES(?,?,?,'human',?)", id, id, id, JSON.stringify(preferences),
  );
  old("chose", { enabled: true, humans: false, agents: true, sound: false, channels: { a: true, b: false }, currency: "EUR" });
  old("never-looked", { enabled: false, humans: true, agents: false, sound: false, channels: {}, channelOrder: ["b"] });
  migrate(sql);
  migrate(sql);
  const saved = sql<{ preferences: string }>("SELECT preferences FROM members ORDER BY id").map(row => JSON.parse(row.preferences));
  expect(saved).toEqual([
    {
      currency: "EUR",
      notify: { level: "mentions", agents: "mine", sound: false },
      channelNotify: { a: { level: "all" }, b: { level: "never" } },
    },
    { channelOrder: ["b"], notify: { level: "all", agents: "mine", sound: true }, channelNotify: {} },
  ]);
  db.close();
});

test("Items and lists deleted before the archive existed can still be restored from it", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  const item = { id: "casa", list: "", name: "Casa Roma" }, list = { id: "stays", name: "Stays" };
  sql("CREATE TABLE list_trash(id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)");
  sql("INSERT INTO list_trash VALUES('a','item',?,1000),('b','item',?,2000),('c','list',?,3000)",
    JSON.stringify({ item, votes: [], plans: [] }), JSON.stringify({ item: { ...item, list: "stays" }, votes: [], plans: [] }),
    JSON.stringify({ list, items: [], votes: [], plans: [] }));
  migrate(sql);
  migrate(sql);
  const month = 30 * 86_400_000;
  expect(sql("SELECT id,kind,op,entity_id,parent_id,title,expires_at,json_extract(payload,'$.votes') AS votes FROM archive ORDER BY id")).toEqual([
    { id: "a", kind: "item", op: "delete", entity_id: "casa", parent_id: null, title: "Casa Roma", expires_at: 1000 + month, votes: "[]" },
    { id: "b", kind: "item", op: "delete", entity_id: "casa", parent_id: "stays", title: "Casa Roma", expires_at: 2000 + month, votes: "[]" },
    { id: "c", kind: "list", op: "delete", entity_id: "stays", parent_id: null, title: "Stays", expires_at: 3000 + month, votes: "[]" },
  ]);
  expect(sql("PRAGMA table_info(list_trash)")).toEqual([]);
  db.close();
});

test("Items deleted while deleting removed them are back for the messages that show them, and only bookings lost by mistake return to the itinerary", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrate(sql);
  sql("DELETE FROM settings");
  const row = (id: string) => ({ id, n: 1, list: "stays", key: "casa", name: id, fields: "{}", state: "pick", done: 0, source: null, author: "kim", at: 1, type: null, manual_fields: null, suggested: 0, trashed: 0 });
  const plan = (item: string) => ({ id: `${item}-plan`, item, times: '{"date":"2027-01-02"}', confirmed: 1, ref: null, author: "kim", at: 1 });
  const vote = (item: string) => ({ item, member: "kim", level: "must" });
  const archive = (id: string, kind: string, payload: object) =>
    sql("INSERT INTO archive VALUES(?,?,'delete',?,NULL,'','kim',1,2,?,NULL)", id, kind, id, JSON.stringify(payload));
  archive("9701885dde424a9a", "list", { list: { id: "stays", type: "stay" }, items: [row("booked"), row("lost")], votes: [vote("lost")], plans: [plan("booked")] });
  archive("c", "list", { list: { id: "old", type: "stay" }, items: [row("cancelled")], votes: [], plans: [plan("cancelled")] });
  archive("b", "item", { item: row("dropped"), votes: [], plans: [plan("dropped")] });
  migrate(sql);
  expect(sql("SELECT * FROM plans")).toEqual([plan("booked")]);
  sql("DELETE FROM plans");
  migrate(sql);
  expect(sql("SELECT id,key,list,type,state,trashed FROM list_items ORDER BY id")).toEqual([
    { id: "booked", key: "casa", list: "", type: "stay", state: "pick", trashed: 0 },
    { id: "cancelled", key: "cancelled:casa", list: "", type: "stay", state: "idea", trashed: 1 },
    { id: "dropped", key: "dropped:casa", list: "", type: null, state: "idea", trashed: 1 },
    { id: "lost", key: "lost:casa", list: "", type: "stay", state: "idea", trashed: 1 },
  ]);
  expect(sql("SELECT * FROM list_votes")).toEqual([vote("lost")]);
  // Restoring a list later must not undo what people changed about a booking that is back already.
  expect(sql("SELECT id FROM archive WHERE json_array_length(payload,'$.plans')>0 AND kind='list'")).toEqual([{ id: "c" }]);
  // It runs once, so what people remove afterwards stays removed.
  expect(sql("SELECT * FROM plans")).toEqual([]);
  db.close();
});

test("A card from before blocks becomes a block at the end of its message, and is only converted once", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrate(sql);
  sql("ALTER TABLE messages ADD COLUMN card TEXT");
  const post = (seq: number, text: string, card: object | null) => sql(
    "INSERT INTO messages(seq,channel,author,origin,clientId,text,at,changed,files,reactions,card) VALUES(?,'general','bot','agent',?,?,0,?,'[]','{}',?)",
    seq, String(seq), text, seq, card && JSON.stringify(card),
  );
  post(1, "Look", { key: "k1", title: 'The "map"', height: 320 });
  post(2, "", { key: "k2", title: "Chart" });
  post(3, "Plain", null);
  migrate(sql);
  migrate(sql);
  const texts = sql<{ text: string }>("SELECT text FROM messages ORDER BY seq").map(row => row.text);
  expect(texts).toEqual(["Look\n\n:::html key=k1 title=\"The map\" height=320\n:::", ":::html key=k2 title=\"Chart\" height=240\n:::", "Plain"]);
  expect(texts.flatMap(htmlKeys)).toEqual(["k1", "k2"]);
  // Apps that already have these messages load them again.
  expect(sql("SELECT value FROM settings WHERE name='resync'")).toEqual([{ value: "1" }]);
  db.close();
});

test("An edit that changed or kept a card from before blocks can still be undone", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrate(sql);
  sql("ALTER TABLE messages ADD COLUMN card TEXT");
  const old = { key: "k1", title: "Map", height: 300 }, next = { ...old, key: "k2" };
  sql("INSERT INTO messages(seq,channel,author,origin,clientId,text,at,changed,files,reactions,card) VALUES(7,'general','bot','agent','c','Final',0,1,'[]','{}',NULL)");
  const edits: [string, object][] = [["swap", { card: [old, next] }], ["words", { text: ["Draft", "Final"] }], ["removal", { card: [next, null] }]];
  edits.forEach(([id, patch], at) => sql(
    "INSERT INTO archive(id,kind,op,entity_id,title,actor,at,expires_at,payload) VALUES(?,'message','edit','7','','bot',?,9,?)", id, at, JSON.stringify(patch)));
  migrate(sql);
  const block = (key: string) => `:::html key=${key} title="Map" height=300\n:::`;
  expect(sql<{ payload: string }>("SELECT payload FROM archive ORDER BY at").map(row => JSON.parse(row.payload))).toEqual([
    { text: [`Draft\n\n${block("k1")}`, `Draft\n\n${block("k2")}`] },
    { text: [`Draft\n\n${block("k2")}`, `Final\n\n${block("k2")}`] },
    { text: [`Final\n\n${block("k2")}`, "Final"] },
  ]);
  db.close();
});

test("What an agent proposed before proposals kept their message gets the request it was working on, unless there were several", () => {
  const db = new Database(":memory:");
  const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
  migrate(sql);
  sql("ALTER TABLE proposals DROP COLUMN message");
  const post = (seq: number, author: string, answerTo: number | null) => sql(
    "INSERT INTO messages(seq,channel,author,origin,clientId,text,at,changed,files,reactions,answerTo) VALUES(?,'general',?,'human',?,'',?,?,'[]','{}',?)", seq, author, String(seq), seq * 10, seq, answerTo);
  post(1, "sam", null); post(2, "sam", null); post(3, "bot", 1); post(4, "bot", 2); post(5, "sam", null); post(6, "bot", 5);
  post(7, "sam", null); post(8, "sam", null); post(9, "bot", 7); post(10, "bot", 8);
  // While it worked on the second request, then before anyone asked, then with two requests open, then by a person.
  for (const [id, author, at] of [["asked", "bot", 35], ["unasked", "bot", 45], ["several", "bot", 85], ["own", "sam", 35]] as const)
    sql("INSERT INTO proposals(id,item,author,at) VALUES(?,'x',?,?)", id, author, at);
  migrate(sql);
  expect(sql("SELECT id,message FROM proposals ORDER BY rowid")).toEqual([{ id: "asked", message: 2 }, { id: "unasked", message: null }, { id: "several", message: null }, { id: "own", message: null }]);
  db.close();
});
