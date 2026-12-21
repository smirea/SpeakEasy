import { z } from "zod";
import { requireThat, type SQL } from "./db.ts";
import { cursor, key, parse } from "./input.ts";

const dataKey = z.string().min(1).max(256).refine(s => s.isWellFormed() && !s.includes("\0"), "Invalid key.");
const scopeFields = {
  shared: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).optional(),
  perUser: z.boolean(),
};
const request = z.strictObject({
  id: key,
  version: cursor,
  operation: z.discriminatedUnion("op", [
    // The body is already parsed JSON. Keep arbitrary object keys intact.
    z.strictObject({ ...scopeFields, op: z.literal("set"), key: dataKey, value: z.unknown().nonoptional() }),
    z.strictObject({ ...scopeFields, op: z.enum(["get", "delete"]), key: dataKey }),
    z.strictObject({ ...scopeFields, op: z.literal("values"), perUser: z.literal(true), key: dataKey }),
    z.strictObject({ ...scopeFields, op: z.literal("entries"), perUser: z.literal(true), key: dataKey.optional() }),
    z.strictObject({ ...scopeFields, op: z.literal("list") }),
  ]),
});

export function artifactData(sql: SQL, viewer: string, body: unknown, changed?: (scope: string) => void) {
  const { id, version, operation } = parse(request, body);
  requireThat(
    sql("SELECT 1 FROM artifacts WHERE id=? AND version=? AND format='html'", id, version).length,
    "HTML artifact not found.", 404,
  );
  // A shared name must never address an artifact's own store, even if it matches its ID.
  const scope = operation.shared === undefined ? id : "shared:" + operation.shared;
  const member = operation.perUser ? viewer : "";
  if (operation.op === "list") {
    const rows = sql<{ key: string; value: string }>("SELECT key,value FROM artifact_data WHERE scope=? AND member=?", scope, member);
    return Object.fromEntries(rows.map(row => [row.key, JSON.parse(row.value)]));
  }
  if (operation.op === "entries") {
    const key = operation.key ?? null;
    return sql<{ key: string; member: string; value: string }>(
      "SELECT key,member,value FROM artifact_data WHERE scope=? AND member<>'' AND (? IS NULL OR key=?)",
      scope, key, key,
    ).map(row => ({ ...row, value: JSON.parse(row.value) }));
  }
  const { key } = operation;
  switch (operation.op) {
    case "get": {
      const [row] = sql<{ value: string }>("SELECT value FROM artifact_data WHERE scope=? AND key=? AND member=?", scope, key, member);
      return row ? JSON.parse(row.value) : null;
    }
    case "values":
      return sql<{ value: string }>("SELECT value FROM artifact_data WHERE scope=? AND key=? AND member<>''", scope, key)
        .map(row => JSON.parse(row.value));
    case "delete": {
      const deleted = sql("DELETE FROM artifact_data WHERE scope=? AND key=? AND member=? RETURNING key", scope, key, member);
      if (deleted.length) changed?.(scope);
      return;
    }
    case "set": {
      const value = JSON.stringify(operation.value);
      const bytes = new TextEncoder().encode(value).length;
      requireThat(bytes <= 16 * 1024, "Keep each value under 16 KiB.", 413);
      // Bound full-store reads. Synchronous workspace SQL keeps the check and write together.
      const [usage] = sql<{ entries: number; bytes: number }>(
        `SELECT count(*) AS entries, coalesce(sum(length(cast(value AS BLOB))),0) AS bytes
         FROM artifact_data WHERE scope=? AND NOT (key=? AND member=?)`, scope, key, member,
      );
      requireThat(usage.entries < 1024 && usage.bytes + bytes <= 512 * 1024, "This store is full (1024 entries or 512 KiB).", 413);
      sql("INSERT OR REPLACE INTO artifact_data(scope,key,member,value) VALUES(?,?,?,?)", scope, key, member, value);
      changed?.(scope);
      return;
    }
  }
}
