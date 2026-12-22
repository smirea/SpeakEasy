import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { insertSpace, migrate, migrateSpaces, type SQL } from "./db.ts";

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
