import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { insertSpace, migrateSpaces, type SQL } from "./db.ts";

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
