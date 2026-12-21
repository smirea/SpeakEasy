import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { SQL } from "./db.ts";
import { authSchema, destination, identify } from "./identity.ts";

test("a workspace ID can only be resumed by its linked Auth subject", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE);" + authSchema);
  const sql: SQL = (text, ...args) => db.query(text).all(...args) as never;
  const first = { sub: "first", email: "person@example.invalid", name: "Alex", emailVerified: false };
  expect(() => identify(sql, first, false)).toThrow("invitation");
  const member = identify(sql, first, true);
  expect(() => identify(sql, { ...first, sub: "second", email: first.email.toUpperCase(), emailVerified: true }, true)).toThrow("linked");
  expect(identify(sql, { ...first, name: "Jo" }, false)).toEqual({ ...member, name: "Jo" });
  expect(sql("SELECT name FROM users")).toEqual([{ name: "Jo" }]);
  identify(sql, { sub: "other", email: "other@example.invalid", name: "Other", emailVerified: true }, true);
  expect(() => identify(sql, { ...first, email: "OTHER@example.invalid" }, false)).toThrow("linked");
  db.close();
});

test("only local room links can be resumed after Auth", () => {
  expect(destination("/speakeasy/general?post=45")).toBe("/speakeasy/general?post=45");
  for (const path of ["//other.test", "/\\other.test", "/..//other.test", "https://other.test", "/api/account/logout"])
    expect(destination(path)).toBe("/");
});
