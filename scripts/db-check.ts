import { Database } from "bun:sqlite";
import { migrate, type SQL } from "../apps/server/src/db.ts";
import {
  answersQuery,
  changesQuery,
  historyQuery,
  memberReadsQuery,
  prunePreviewsQuery,
  threadHistoryQuery,
  threadParticipantQuery,
  threadSummaryQuery,
  topHistoryQuery,
  unreadQuery,
} from "../apps/server/src/store.ts";
import { channelCountQuery, channelSinceQuery, dueQuery, repliesQuery, wakeHistoryQuery } from "../apps/server/src/wakes.ts";

const db = new Database(":memory:");
const sql: SQL = (query, ...args) => db.query(query).all(...args) as never;
for (const mode of ["fresh", "existing"]) {
  migrate(sql);
  for (const [query, index, args] of [
    [historyQuery, "history", ["general", 50, 25]],
    [wakeHistoryQuery, "history", ["general", 50, 51]],
    [topHistoryQuery, "top_history", ["general", 50, 25]],
    [threadHistoryQuery, "thread_history", [10, 50, 25]],
    [threadSummaryQuery, "live_thread", [10]],
    [threadParticipantQuery, "live_thread", [10, "guide"]],
    [answersQuery, "live_answers", [42]],
    [repliesQuery, "live_replies", ["guide", 42, null]],
    [changesQuery, "changes", [7]],
    [unreadQuery, "history", ["general", 12, "sam"]],
    [memberReadsQuery, "sqlite_autoindex_reads_1", ["sam"]],
    [prunePreviewsQuery, "link_previews_at", [100]],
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
console.log("Verified history, thread, replay, unread and wake delivery indexes.");
