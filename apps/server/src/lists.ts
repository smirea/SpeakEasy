import { z } from "zod";
import { itemKey, itemStates, orderLists, voteLevels, type ItemState, type List, type ListItem, type Member, type Trip, type VoteLevel } from "@repo/shared";
import { id, Problem, requireThat } from "./db.ts";
import { key, parse } from "./input.ts";
import type { Store } from "./store.ts";

const text = (max: number) => z.string().trim().min(1).max(max);
const link = z.string().trim().max(2048)
  .refine(value => /^https?:\/\/\S+$/i.test(value) && URL.canParse(value), "Use an http or https link.");
const fields = {
  href: link,
  photo: link,
  rating: z.number().min(0).max(10),
  reviews: z.number().int().min(0),
  price: z.number().min(0).max(1e12),
  pricePerPerson: z.number().min(0).max(1e12),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, "Use a three-letter currency code.").transform(code => code.toUpperCase()),
  place: text(120),
  mapsUrl: link,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  extras: z.array(z.tuple([z.string().trim().max(40), text(200)])).max(12),
  note: text(500),
};
type Fields = typeof fields;
function each<T>(wrap: (field: z.ZodType) => T) {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, wrap(field)])) as { [K in keyof Fields]: T };
}
const optional = each(field => field.optional()) as { [K in keyof Fields]: z.ZodOptional<Fields[K]> };
const clearable = each(field => field.nullable().optional()) as { [K in keyof Fields]: z.ZodOptional<z.ZodNullable<Fields[K]>> };
// A page's markup is written by an agent. One bad attribute must not cost someone their vote.
const lenient = each(field => field.optional().catch(undefined)) as { [K in keyof Fields]: z.ZodCatch<z.ZodOptional<Fields[K]>> };

const listName = text(60);
const kind = z.enum(["one", "several"]);
const itemName = text(120);
const state = z.enum(itemStates);
const op = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add-list"), name: listName, kind, trackDone: z.boolean().optional() }),
  z.strictObject({
    op: z.literal("edit-list"), list: key, name: listName.optional(), kind: kind.optional(),
    trackDone: z.boolean().optional(),
  }),
  z.strictObject({ op: z.literal("remove-list"), list: key }),
  z.strictObject({ op: z.literal("reorder-lists"), order: z.array(key).min(1).max(40) }),
  z.strictObject({
    op: z.literal("add-item"), list: key, name: itemName, key: text(400).optional(), source: key.optional(),
    state: state.optional(), done: z.boolean().optional(), ...optional,
  }),
  z.strictObject({ op: z.literal("edit-item"), item: key, name: itemName.optional(), ...clearable }),
  z.strictObject({ op: z.literal("set-state"), item: key, state }),
  z.strictObject({ op: z.literal("set-done"), item: key, done: z.boolean() }),
  z.strictObject({ op: z.literal("remove-item"), item: key }),
  z.strictObject({
    op: z.literal("vote"), level: z.enum(voteLevels).nullable(), item: key.optional(),
    add: z.object({ list: key, name: itemName, key: text(400).optional(), source: key.optional().catch(undefined), ...lenient }).optional(),
  }),
  z.strictObject({ op: z.literal("seen") }),
]);
const request = z.object({ ops: z.array(op).min(1).max(100) });
type Op = z.infer<typeof op>;

type ListRow = Pick<List, "id" | "name" | "kind"> & { track_done: number };
type ItemRow = Pick<ListItem, "id" | "n" | "key" | "name" | "state" | "author" | "at"> & {
  list: string;
  fields: string;
  done: number;
  source: string | null;
};
type Draft = { name: string; key?: string; source?: string; fields: Record<string, unknown> };

export const tripOff = "Trip planning is off in this workspace. A person can switch it on in workspace settings.";

export function tripState(store: Store, member: string): Trip {
  const { sql } = store;
  const votes = new Map<string, Record<string, VoteLevel>>();
  for (const vote of sql<{ item: string; member: string; level: VoteLevel }>("SELECT item,member,level FROM list_votes")) {
    const tally = votes.get(vote.item) ?? {};
    tally[vote.member] = vote.level;
    votes.set(vote.item, tally);
  }
  const listRows = sql<ListRow>("SELECT id,name,kind,track_done FROM lists ORDER BY position, rowid");
  const trackDoneByList = new Map(listRows.map(list => [list.id, Boolean(list.track_done)]));
  const items = new Map<string, ListItem[]>();
  for (const { list, fields, source, done, ...row } of sql<ItemRow>("SELECT * FROM list_items ORDER BY n")) {
    const group = items.get(list) ?? [];
    group.push({
      ...JSON.parse(fields),
      ...row,
      ...(source && { source }),
      ...(trackDoneByList.get(list) && done ? { done: true } : {}),
      votes: votes.get(row.id) ?? {},
    });
    items.set(list, group);
  }
  return {
    lists: listRows.map(({ track_done, ...list }) => ({
      ...list,
      ...(track_done ? { trackDone: true } : {}),
      items: items.get(list.id) ?? [],
    })),
    seen: sql<{ seen: number }>("SELECT seen FROM list_reads WHERE member=?", member)[0]?.seen ?? 0,
  };
}

/** Applies each operation in order. `notify` runs once if anything changed, even when a later operation fails. */
export function updateLists(store: Store, actor: Member, input: unknown, notify: (personal: boolean) => void) {
  requireThat(store.setting("trip"), tripOff, 403);
  const { ops } = parse(request, input);
  const results: { list?: string; item?: string }[] = [];
  try {
    for (const next of ops) {
      try {
        results.push(apply(store, actor, next));
      } catch (error) {
        if (!(error instanceof Problem) || ops.length === 1) throw error;
        const applied = results.length ? ` Operations before it were applied.` : "";
        throw new Problem(`ops.${results.length} — ${error.message}${applied}`, error.status);
      }
    }
  } finally {
    if (results.length) notify(ops.slice(0, results.length).every(next => next.op === "seen"));
  }
  return { results };
}

function apply(store: Store, actor: Member, next: Op): { list?: string; item?: string } {
  const { sql } = store;
  switch (next.op) {
    case "add-list": {
      requireThat(sql<{ total: number }>("SELECT count(*) AS total FROM lists")[0].total < 40, "This workspace already has 40 lists.");
      const list = id();
      const position = sql<{ next: number }>("SELECT coalesce(max(position) + 1, 0) AS next FROM lists")[0].next;
      sql(
        "INSERT INTO lists(id,name,kind,position,track_done) VALUES(?,?,?,?,?)",
        list, next.name, next.kind, position, next.trackDone ? 1 : 0,
      );
      store.bump();
      return { list };
    }
    case "edit-list": {
      const list = listRow(store, next.list);
      const kind = next.kind ?? list.kind;
      const trackDone = next.trackDone ?? Boolean(list.track_done);
      sql(
        "UPDATE lists SET name=?,kind=?,track_done=? WHERE id=?",
        next.name ?? list.name, kind, trackDone ? 1 : 0, list.id,
      );
      if (kind === "several") sql("UPDATE list_items SET state='idea' WHERE list=? AND state='backup'", list.id);
      // A list that picks one keeps its earliest winner.
      else sql(
        `UPDATE list_items SET state='idea' WHERE list=? AND state='pick'
         AND n>(SELECT min(n) FROM list_items WHERE list=? AND state='pick')`, list.id, list.id,
      );
      store.bump();
      return { list: list.id };
    }
    case "remove-list": {
      const list = listRow(store, next.list);
      sql("DELETE FROM list_votes WHERE item IN (SELECT id FROM list_items WHERE list=?)", list.id);
      sql("DELETE FROM list_items WHERE list=?", list.id);
      sql("DELETE FROM lists WHERE id=?", list.id);
      store.bump();
      return { list: list.id };
    }
    case "reorder-lists": {
      const current = sql<{ id: string }>("SELECT id FROM lists ORDER BY position, rowid");
      const ordered = orderLists(current, next.order);
      if (ordered.every((list, i) => list.id === current[i]?.id)) return {};
      for (const [position, list] of ordered.entries()) {
        sql("UPDATE lists SET position=? WHERE id=?", position, list.id);
      }
      store.bump();
      return {};
    }
    case "add-item": {
      const { op: _, list, name, key, source, state, done, ...rest } = next;
      const target = listRow(store, list);
      // Refuse before saving, so a refused operation leaves nothing behind.
      if (state) allowState(target, state);
      if (done !== undefined) requireThat(target.track_done, "Enable Mark as done on this list before marking items done.");
      const item = save(store, actor.id, target, { name, key, source, fields: rest }, true);
      if (state && state !== item.state) setState(store, item, state);
      if (done !== undefined && Boolean(item.done) !== done) {
        sql("UPDATE list_items SET done=? WHERE id=?", done ? 1 : 0, item.id);
        store.bump();
      }
      return { item: item.id };
    }
    case "edit-item": {
      const item = itemRow(store, next.item);
      const { op: _, item: __, name, ...patch } = next;
      const merged = JSON.parse(item.fields);
      for (const [field, value] of Object.entries(patch)) {
        if (value === null) delete merged[field];
        else if (value !== undefined) merged[field] = value;
      }
      sql("UPDATE list_items SET name=?,fields=? WHERE id=?", name ?? item.name, JSON.stringify(merged), item.id);
      store.bump();
      return { item: item.id };
    }
    case "set-state":
      setState(store, itemRow(store, next.item), next.state);
      return { item: next.item };
    case "set-done": {
      const item = itemRow(store, next.item);
      const list = listRow(store, item.list);
      requireThat(list.track_done, "Enable Mark as done on this list before marking items done.");
      sql("UPDATE list_items SET done=? WHERE id=?", next.done ? 1 : 0, item.id);
      store.bump();
      return { item: item.id };
    }
    case "remove-item": {
      const item = itemRow(store, next.item);
      sql("DELETE FROM list_votes WHERE item=?", item.id);
      sql("DELETE FROM list_items WHERE id=?", item.id);
      store.bump();
      return { item: item.id };
    }
    case "vote": {
      const voter = voterId(store, actor);
      requireThat(!next.item !== !next.add, "Supply either item or add.");
      let item = next.item && itemRow(store, next.item).id;
      if (next.add) {
        const { list, name, key, source, ...rest } = next.add;
        // Clearing a vote on something nobody added leaves the list alone.
        if (!next.level && !find(store, list, itemKey({ key, href: rest.href, name }))) return {};
        item = save(store, voter, listRow(store, list), { name, key, source, fields: rest }, false).id;
      }
      if (next.level) sql("INSERT OR REPLACE INTO list_votes(item,member,level) VALUES(?,?,?)", item!, voter, next.level);
      else sql("DELETE FROM list_votes WHERE item=? AND member=?", item!, voter);
      store.bump();
      return { item };
    }
    case "seen": {
      const reader = voterId(store, actor);
      sql(
        "INSERT INTO list_reads(member,seen) VALUES(?,?) ON CONFLICT(member) DO UPDATE SET seen=max(seen,excluded.seen)",
        reader, store.seq(),
      );
      return {};
    }
  }
}

// Votes and read markers always belong to a person: an agent acts on behalf of its human owner.
function voterId(store: Store, actor: Member) {
  if (actor.kind === "human") return actor.id;
  return store.owner(actor.id, "Only people and their agents can vote.").id;
}

function listRow(store: Store, list: string) {
  const row = store.sql<ListRow>("SELECT id,name,kind,track_done FROM lists WHERE id=?", list)[0];
  requireThat(row, "List not found. Read workspace_state.trip for the current lists.", 404);
  return row;
}
function itemRow(store: Store, item: string) {
  const row = store.sql<ItemRow>("SELECT * FROM list_items WHERE id=?", item)[0];
  requireThat(row, "Item not found.", 404);
  return row;
}
function find(store: Store, list: string, key: string) {
  return store.sql<ItemRow>("SELECT * FROM list_items WHERE list=? AND key=?", list, key)[0];
}

// The same key in a list is the same item. `merge` lets an agent fill in details on a repeat add.
// A person's first vote from a page only creates the item, so it can't undo edits made since.
// Either way an item without a page takes the one it is next seen on.
function save(store: Store, author: string, list: ListRow, draft: Draft, merge: boolean): ItemRow {
  const { sql } = store;
  const key = itemKey({ key: draft.key, href: draft.fields.href as string | undefined, name: draft.name });
  const fields = JSON.parse(JSON.stringify(draft.fields));
  const known = draft.source && sql("SELECT 1 FROM artifacts WHERE id=? LIMIT 1", draft.source).length;
  if (merge) requireThat(!draft.source || known, "Source page not found.", 404);
  const source = known ? draft.source! : null;
  const existing = find(store, list.id, key);
  if (existing) {
    const next = {
      ...existing,
      source: (merge && source) || existing.source || source,
      ...(merge && { name: draft.name, fields: JSON.stringify({ ...JSON.parse(existing.fields), ...fields }) }),
    };
    if (next.source !== existing.source || merge) {
      sql("UPDATE list_items SET name=?,fields=?,source=? WHERE id=?", next.name, next.fields, next.source, next.id);
      store.bump();
    }
    return next;
  }
  requireThat(sql<{ total: number }>("SELECT count(*) AS total FROM list_items")[0].total < 500, "This workspace already has 500 list items.");
  const row: ItemRow = {
    id: id(), n: store.bump(), list: list.id, key, name: draft.name, fields: JSON.stringify(fields),
    state: "idea", done: 0, source, author, at: store.now(),
  };
  sql(
    "INSERT INTO list_items(id,n,list,key,name,fields,state,done,source,author,at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
    row.id, row.n, row.list, row.key, row.name, row.fields, row.state, row.done, row.source, row.author, row.at,
  );
  return row;
}

function allowState(list: ListRow, state: ItemState) {
  requireThat(state !== "backup" || list.kind === "one", "Only a list that picks one item can have a backup.");
}

function setState(store: Store, item: ItemRow, state: ItemState) {
  const { sql } = store;
  const list = listRow(store, item.list);
  const { kind } = list;
  allowState(list, state);
  // One winner and one backup at a time. Whatever it replaces goes back to being an idea.
  if (kind === "one" && state !== "idea") {
    sql("UPDATE list_items SET state='idea' WHERE list=? AND id<>? AND state=?", item.list, item.id, state);
  }
  sql("UPDATE list_items SET state=? WHERE id=?", state, item.id);
  store.bump();
}
