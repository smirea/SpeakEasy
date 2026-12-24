import { htmlKeys, type Message } from "@repo/shared";
import { id, requireThat, type Value } from "./db.ts";
import type { Store } from "./store.ts";

/** What only exists while trip planning is on. */
export const tripArchiveKinds = ["item", "list", "plan"] as const;
export const archiveKinds = [...tripArchiveKinds, "page", "channel", "message"] as const;
export const archiveOps = ["delete", "merge", "edit"] as const;
export type ArchiveKind = (typeof archiveKinds)[number];
export type ArchiveOp = (typeof archiveOps)[number];
/** What an edit replaced, by field. */
export type Patch = Record<string, [before: unknown, after: unknown]>;
export type ArchiveEntry = {
  id: string;
  kind: ArchiveKind;
  op: ArchiveOp;
  entity: string;
  parent: string | null;
  title: string;
  by: string;
  at: number;
  expiresAt: number;
  payload: unknown;
  /** Stored objects to delete once the entry is gone: `pages/<key>` for a page or its HTML, anything else under the workspace. */
  keys: string[];
};
export type ArchiveFilter = {
  kinds: readonly ArchiveKind[];
  op?: ArchiveOp;
  parent?: string;
  entity?: string;
  query?: string;
  since?: number;
  limit: number;
};
type Row = {
  id: string; kind: ArchiveKind; op: ArchiveOp; entity_id: string; parent_id: string | null; title: string;
  actor: string; at: number; expires_at: number; payload: string; r2_keys: string | null;
};
type Subject = { kind: ArchiveKind; entity: string; parent?: string | null; title: string; by: string; keys?: string[] };

const dayMs = 86_400_000;
const lifetime: Record<ArchiveOp, number> = { delete: 30 * dayMs, merge: 30 * dayMs, edit: 14 * dayMs };
export const maxDeletions = 500;
export const maxEdits = 15;
export const coalesceMs = 5 * 60_000;
/** A SQLite row holds 2 MB at most, and a long channel is bigger than that. */
export const maxInlinePayload = 250_000;

// Entries can share a millisecond. The index is ascending, so that reading it backwards also orders those by rowid.
export const latestArchiveQuery = "SELECT * FROM archive WHERE kind=? AND entity_id=? ORDER BY at DESC, rowid DESC LIMIT 1";
export const archiveDueQuery = "SELECT min(expires_at) AS due FROM archive";
export const expireArchiveQuery = "DELETE FROM archive WHERE expires_at<=? RETURNING r2_keys";

export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function changes<T extends object>(before: T, after: T, fields: readonly (keyof T & string)[]): Patch {
  return Object.fromEntries(fields.filter(name => !same(before[name], after[name])).map(name => [name, [before[name], after[name]]]));
}

/** The stored objects a message is made of: its files, any forwarded email HTML, and the HTML in its text. */
export function mediaKeys({ files, text, origin, html }: Pick<Message, "files" | "text" | "origin" | "html">) {
  const keys = files.map(file => file.key);
  if (html) keys.push(`pages/${html}`);
  if (origin === "human" || origin === "agent") keys.push(...htmlKeys(text).map(key => `pages/${key}`));
  return keys;
}

/**
 * What people and agents deleted or overwrote, for a while. Nothing that serves the workspace reads this. An entry past
 * its time is as good as gone, and the next alarm deletes it with its stored objects.
 */
export class Archive {
  constructor(private readonly store: Store) {}

  save(op: "delete" | "merge", subject: Subject, payload: object) {
    const token = this.insert(op, subject, payload);
    this.cap(maxDeletions, "op<>'edit'");
    return token;
  }
  /**
   * Quick edits by one person read as one, unless that would lose the only trace of a stored object. A restore stays
   * apart, or restoring the rest of an edit later would bring back what it undid.
   */
  edit(subject: Subject, patch: Patch, restored = false) {
    const { store } = this;
    const at = store.now();
    const last = store.sql<Row>(latestArchiveQuery, subject.kind, subject.entity)[0];
    if (restored || subject.keys?.length || last?.op !== "edit" || last.actor !== subject.by || at - last.at > coalesceMs || last.expires_at <= at) {
      this.insert("edit", subject, patch);
      this.cap(maxEdits, "op='edit' AND kind=? AND entity_id=?", subject.kind, subject.entity);
      return;
    }
    const merged: Patch = JSON.parse(last.payload);
    for (const [field, [before, after]] of Object.entries(patch)) {
      const first = field in merged ? merged[field][0] : before;
      if (same(first, after)) delete merged[field];
      else merged[field] = [first, after];
    }
    store.sql(
      "UPDATE archive SET title=?,at=?,expires_at=?,payload=? WHERE id=?",
      // Edits that cancel out leave nothing to recover.
      subject.title.slice(0, 160), at, Object.keys(merged).length ? at + lifetime.edit : at, JSON.stringify(merged), last.id,
    );
  }
  private insert(op: ArchiveOp, { kind, entity, parent, title, by, keys }: Subject, payload: object) {
    const token = id(), at = this.store.now();
    this.store.sql(
      `INSERT INTO archive(id,kind,op,entity_id,parent_id,title,actor,at,expires_at,payload,r2_keys)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      token, kind, op, entity, parent || null, title.slice(0, 160), by, at, at + lifetime[op], JSON.stringify(payload),
      keys?.length ? JSON.stringify(keys) : null,
    );
    return token;
  }
  /** Expires all but the newest, so that only the alarm ever deletes stored objects. */
  private cap(keep: number, where: string, ...args: Value[]) {
    const now = this.store.now();
    this.store.sql(
      `UPDATE archive SET expires_at=? WHERE id IN (
        SELECT id FROM archive WHERE ${where} AND expires_at>? ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?
      )`, now, ...args, now, keep,
    );
  }

  find(token: string): ArchiveEntry | undefined {
    const row = this.store.sql<Row>("SELECT * FROM archive WHERE id=? AND expires_at>?", token, this.store.now())[0];
    return row && { ...summary(row), payload: JSON.parse(row.payload), keys: row.r2_keys ? JSON.parse(row.r2_keys) : [] };
  }
  entry(token: string) {
    const entry = this.find(token);
    requireThat(entry, "Archive entry not found. It may have expired or been restored already.", 404);
    return entry;
  }
  list({ kinds, op, parent, entity, query, since, limit }: ArchiveFilter) {
    const where: string[] = [], args: Value[] = [];
    const only = (condition: string, ...values: Value[]) => {
      where.push(condition);
      args.push(...values);
    };
    only("expires_at>?", this.store.now());
    only(`kind IN (${kinds.map(() => "?").join(",")})`, ...kinds);
    if (op) only("op=?", op);
    if (parent) only("parent_id=?", parent);
    if (entity) only("entity_id=?", entity);
    if (query) only("instr(lower(title),lower(?))>0", query);
    if (since !== undefined) only("at>=?", since);
    return this.store.sql<Omit<Row, "payload" | "r2_keys">>(
      `SELECT id,kind,op,entity_id,parent_id,title,actor,at,expires_at FROM archive
       WHERE ${where.join(" AND ")} ORDER BY at DESC, rowid DESC LIMIT ?`, ...args, limit,
    ).map(summary);
  }

  /** The earlier values of an edit, once it is certain that putting them back overwrites nothing newer. */
  before(entry: ArchiveEntry, live: (field: string) => unknown, fields?: string[]): Record<string, unknown> {
    const patch = entry.payload as Patch;
    const names = fields?.length ? [...new Set(fields)] : Object.keys(patch);
    const unknown = names.filter(name => !Object.hasOwn(patch, name));
    requireThat(!unknown.length, `This edit didn't change ${unknown.join(", ")}. It changed ${Object.keys(patch).join(", ")}.`);
    const newer = names.filter(name => !same(live(name), patch[name][1]));
    requireThat(
      !newer.length,
      `${entry.kind} ${entry.entity} ("${entry.title}") changed again since: ${newer.join(", ")}. Restore other fields with \`fields\`, or read this entry and edit it by hand.`,
      409,
    );
    const rest = Object.fromEntries(Object.entries(patch).filter(([name]) => !names.includes(name)));
    if (Object.keys(rest).length) this.store.sql("UPDATE archive SET payload=? WHERE id=?", JSON.stringify(rest), entry.id);
    else this.remove(entry.id);
    return Object.fromEntries(names.map(name => [name, patch[name][0]]));
  }
  remove(token: string) {
    this.store.sql("DELETE FROM archive WHERE id=?", token);
  }

  nextDue() {
    return this.store.sql<{ due: number | null }>(archiveDueQuery)[0].due;
  }
  /** Deletes expired entries. Returns the stored objects to delete with them. */
  prune() {
    const expired = this.store.sql<Pick<Row, "r2_keys">>(expireArchiveQuery, this.store.now());
    return this.unused(expired.flatMap(row => (row.r2_keys ? JSON.parse(row.r2_keys) as string[] : [])));
  }
  /** The stored objects that neither the workspace nor another entry points at. */
  unused(keys: string[]) {
    if (!keys.length) return [];
    return this.store.sql<{ key: string }>(
      `SELECT DISTINCT value AS key FROM json_each(?) WHERE value NOT IN (
        SELECT 'pages/' || key FROM artifacts
        UNION ALL SELECT 'pages/' || page_html.key FROM page_html JOIN artifacts ON artifacts.key=page_html.page
        UNION ALL SELECT 'pages/' || html FROM messages WHERE html IS NOT NULL
        UNION ALL SELECT json_extract(file.value,'$.key') FROM messages, json_each(messages.files) file WHERE files<>'[]'
        UNION ALL SELECT substr(json_extract(fields,'$.photo'),6) FROM list_items WHERE json_extract(fields,'$.photo') LIKE 'file:%'
        UNION ALL SELECT substr(photo.value,6) FROM list_items, json_each(list_items.fields,'$.photos') photo
        UNION ALL SELECT json_extract(ref.value,'$.file.key') FROM list_items, json_each(list_items.fields,'$.refs') ref WHERE json_extract(ref.value,'$.file.key') IS NOT NULL
        UNION ALL SELECT kept.value FROM archive, json_each(archive.r2_keys) kept WHERE r2_keys IS NOT NULL
      ) AND NOT EXISTS (SELECT 1 FROM messages WHERE origin IN ('human','agent') AND value LIKE 'pages/%' AND instr(text,substr(value,7)))`, JSON.stringify(keys),
    ).map(row => row.key);
  }
  /** Pages and cards live outside the workspace's own folder, so deleting the workspace has to name them. */
  pageKeys() {
    return this.store.sql<{ key: string }>(
      "SELECT substr(kept.value,7) AS key FROM archive, json_each(archive.r2_keys) kept WHERE r2_keys IS NOT NULL AND kept.value LIKE 'pages/%'",
    ).map(row => row.key);
  }
}

function summary(row: Omit<Row, "payload" | "r2_keys">) {
  return {
    id: row.id, kind: row.kind, op: row.op, entity: row.entity_id, parent: row.parent_id, title: row.title,
    by: row.actor, at: row.at, expiresAt: row.expires_at,
  };
}
