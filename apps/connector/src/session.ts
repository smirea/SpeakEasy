import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";

export function directory(identity: string) {
  return `${homedir()}/.local/state/chat-stf/${identity}`;
}

export function identity(key: string) {
  return new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 24);
}

export type Turn = {
  channel: string;
  title: string;
  threadId: string | null;
  through: number;
  runId: string | null;
  handled: number;
  answered: number;
  notified: number;
};

// Persist only routing and delivery receipts. Keep credentials and transcripts out of this database.
export class Sessions {
  private db: Database;

  constructor(dir?: string) {
    if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.db = new Database(dir ? dir + "/threads.sqlite" : ":memory:");
    // Keep a single writer even between transactions. A crash releases the OS lock.
    this.db.run("PRAGMA locking_mode=EXCLUSIVE");
    this.db.run(`CREATE TABLE IF NOT EXISTS turns (
      channel TEXT PRIMARY KEY, title TEXT, threadId TEXT, through INTEGER, runId TEXT, handled INTEGER
    )`);
    this.db.run("BEGIN EXCLUSIVE");
    const columns = this.db.query("PRAGMA table_info(turns)").all() as { name: string }[];
    for (const column of ["answered", "notified"]) {
      if (!columns.some(c => c.name === column))
        this.db.run(`ALTER TABLE turns ADD COLUMN ${column} INTEGER DEFAULT 0`);
    }
    this.db.run("COMMIT");
  }

  get(channel: string) {
    return this.db.query<Turn, [string]>("SELECT * FROM turns WHERE channel=?").get(channel);
  }

  begin(channel: string, title: string, through: number) {
    const { changes } = this.db.run(
      `INSERT INTO turns(channel,title,through,handled) VALUES (?,?,?,0)
      ON CONFLICT(channel) DO UPDATE SET through=excluded.through, runId=NULL, handled=0, answered=0, notified=0
      WHERE turns.through < excluded.through`,
      [channel, title, through],
    );
    const turn = this.get(channel)!;
    if (turn.through !== through) throw new Error("Received a stale wake.");
    return { ...turn, recover: !changes };
  }

  attach(turn: Turn, threadId: string, runId: string) {
    this.db.run("UPDATE turns SET threadId=?,runId=? WHERE channel=? AND through=?", [
      threadId,
      runId,
      turn.channel,
      turn.through,
    ]);
  }

  answered(turn: Turn, threadId: string) {
    this.db.run("UPDATE turns SET threadId=?,answered=1 WHERE channel=? AND through=?", [
      threadId,
      turn.channel,
      turn.through,
    ]);
  }

  notified(turn: Turn) {
    this.db.run("UPDATE turns SET notified=1 WHERE channel=? AND through=?", [turn.channel, turn.through]);
  }

  handled(channel: string, through: number) {
    this.db.run("UPDATE turns SET handled=1 WHERE channel=? AND through=?", [channel, through]);
  }
}

export function replyId(channel: string, through: number, part = 0) {
  return `t3-${channel}-${through}-${part}`;
}
