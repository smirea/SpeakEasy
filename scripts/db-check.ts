import { Database } from "bun:sqlite";
import { migrate, type SQL } from "../apps/server/src/db.ts";
import { answersQuery, changesQuery, historyQuery, unreadQuery } from "../apps/server/src/store.ts";
import { channelCountQuery, channelSinceQuery, dueQuery, repliesQuery } from "../apps/server/src/wakes.ts";

const db = new Database(":memory:");
const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
for (const mode of ["fresh", "existing"]) {
  migrate(sql);
  for (const [query, index, args] of [
    [historyQuery, "history", ["general", 50, 25]],
    [answersQuery, "live_answers", [42]],
    [repliesQuery, "live_replies", ["guide", 42]],
    [changesQuery, "changes", [7]],
    [unreadQuery, "history", ["general", 12, "sam"]],
    [channelCountQuery, "history", ["general", 50]],
    [channelSinceQuery, "history", ["general", 12, 50]],
    [dueQuery, "due_wakes", [100]],
  ] as const) {
    const plan = sql<{ detail: string }>(`EXPLAIN QUERY PLAN ${query}`, ...args)
      .map(r => r.detail)
      .join(" ");
    if (!plan.includes(`INDEX ${index}`) || /SCAN |TEMP B-TREE/.test(plan)) {
      throw new Error(`${mode}: ${query}\n${plan}`);
    }
  }
}
db.close();
console.log("Verified history, replay, unread and wake delivery indexes.");
