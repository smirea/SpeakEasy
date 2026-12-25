import tzLookup from "@photostructure/tz-lookup";
import { z } from "zod";
import {
  airbnbQuote, confirmedNotice, daysBetween, defaultItemType, detailSpecs, formatDates, formatPlan, formatPrice, isDate, isMapUrl, isZone, itemKey, itemPhotos, itemStates, itemType,
  itemTypeNames, listLayouts, emailParts, messageSnippet, movePlan, orderLists, planNotes, proposedPlan, refKey, sameTimes, voteLabels, voteLevels, weekdays, type DetailKind, type ItemState, type ItemType,
  type ItemFields, type ItemRef, type List, type ListItem, type ListLayout, type LogEntry, type Member, type Plan, type PlanTimes, type Proposal, type ProposedTimes, type Trip, type TripDates, type VoteLevel,
} from "@repo/shared";
import { replaceStandardEmoji } from "@repo/shared/emoji";
import { changes, same, type ArchiveEntry } from "./archive.ts";
import { id, itemLinkFilter, Problem, requireThat } from "./db.ts";
import { key, parse } from "./input.ts";
import type { Store } from "./store.ts";

/** What a listing says about itself. `photos` are addresses to copy, best first. */
export type Found = { name?: string; type?: ItemType; fields: ItemFields; photos: string[] };

/** How many can wait at once, so anything waiting can also be answered at once. */
const maxProposals = 200;
const text = (max: number) => z.string().trim().min(1).max(max);
const link = z.string().trim().max(2048)
  .refine(value => /^https?:\/\/\S+$/i.test(value) && URL.canParse(value), "Use an http or https link.");
const fields = {
  href: link,
  photo: z.union([link, z.string().regex(/^file:[a-f0-9-]{36}$/)]),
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
  compactDescription: text(120),
  summary: text(400),
  priceLevel: z.number().int().min(1).max(4),
};
type Fields = typeof fields;
function each<T>(wrap: (field: z.ZodType) => T) {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, wrap(field)])) as { [K in keyof Fields]: T };
}
const optional = each(field => field.optional()) as { [K in keyof Fields]: z.ZodOptional<Fields[K]> };
const clearable = each(field => field.nullable().optional()) as { [K in keyof Fields]: z.ZodOptional<z.ZodNullable<Fields[K]>> };
// A page's markup is written by an agent. One bad attribute must not cost someone their vote.
const lenient = each(field => field.optional().catch(undefined)) as { [K in keyof Fields]: z.ZodCatch<z.ZodOptional<Fields[K]>> };

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time such as 19:30.");
const date = z.string().refine(isDate, "Use a real date such as 2027-01-03.");
const detailValues: Record<DetailKind, z.ZodType> = {
  text: text(120),
  number: z.number().min(0).max(1000),
  minutes: z.number().int().min(1).max(10_080),
  time,
  days: z.array(z.enum(weekdays)).min(1).max(7),
  date,
  member: text(60),
};
const eachDetail = (wrap: (value: z.ZodType) => z.ZodType) =>
  Object.fromEntries(Object.entries(detailSpecs).map(([name, { kind }]) => [name, wrap(detailValues[kind])]));
const typed = {
  type: z.enum(itemTypeNames).optional(),
  details: z.strictObject(eachDetail(value => value.nullable().optional())).optional(),
};
const lenientTyped = {
  type: typed.type.catch(undefined),
  details: z.object(eachDetail(value => value.optional().catch(undefined))).optional().catch(undefined),
};

const listName = text(60);
const kind = z.enum(["one", "several"]);
const itemName = text(120);
const state = z.enum(itemStates);
const list = { type: z.enum(itemTypeNames).optional(), layout: z.enum(listLayouts).optional() };
const override = z.boolean().optional();
const ref = text(120);
const notes = {
  ref,
  info: text(2000),
  zone: z.string().max(60).refine(isZone, "Use an IANA time zone such as America/New_York."),
};
const attached = z.strictObject({
  message: z.number().int().positive().optional(), file: text(200).optional(), page: key.optional(), href: link.optional(), label: text(120).optional(),
}).refine(({ message, file, page, href }) => [message ?? file, page, href].filter(Boolean).length === 1, "Point at one message, page or link.");
const refs = z.array(attached).min(1);
/** Something for the itinerary that isn't anywhere yet. */
const added = z.strictObject({ list: key.optional(), name: itemName, key: text(400).optional(), source: key.optional(), ...optional, ...typed });
const op = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add-list"), name: listName, kind, trackDone: z.boolean().optional(), ...list }),
  z.strictObject({
    op: z.literal("edit-list"), list: key, name: listName.optional(), kind: kind.optional(),
    trackDone: z.boolean().optional(), override, ...list,
  }),
  // Deleting a list leaves the itinerary alone, so `override` does nothing. Agents that learned the earlier tool still send it.
  z.strictObject({ op: z.literal("remove-list"), list: key, override }),
  z.strictObject({ op: z.literal("reorder-lists"), order: z.array(key).min(1).max(40) }),
  z.strictObject({
    op: z.literal("add-item"), list: key, name: itemName, key: text(400).optional(), source: key.optional(),
    state: state.optional(), done: z.boolean().optional(), override, ...optional, ...typed,
  }),
  z.strictObject({ op: z.literal("edit-item"), item: key, name: itemName.optional(), override, ...clearable, ...typed }),
  z.strictObject({ op: z.literal("move-item"), item: key, list: key }),
  z.strictObject({ op: z.literal("keep-item"), item: key, list: key.optional() }),
  z.strictObject({ op: z.literal("merge-items"), from: key, into: key, override }),
  z.strictObject({ op: z.literal("set-state"), item: key, state }),
  z.strictObject({ op: z.literal("set-done"), item: key, done: z.boolean() }),
  z.strictObject({ op: z.literal("set-trashed"), item: key, trashed: z.boolean() }),
  z.strictObject({ op: z.literal("remove-item"), item: key, override }),
  z.strictObject({ op: z.literal("undo"), undo: key }),
  z.strictObject({
    op: z.literal("vote"), level: z.enum(voteLevels).nullable(), item: key.optional(),
    add: z.object({ list: key, name: itemName, key: text(400).optional(), source: key.optional().catch(undefined), ...lenient, ...lenientTyped }).optional(),
  }),
  z.strictObject({ op: z.literal("seen") }),
  z.strictObject({ op: z.literal("set-dates"), dates: z.strictObject({ start: date, end: date, startTime: time.optional(), endTime: time.optional() }).nullable() }),
  z.strictObject({
    op: z.literal("schedule"), item: key.optional(),
    add: added.optional(),
    date, end: date.optional(), time: time.optional(), endTime: time.optional(), confirmed: z.boolean().optional(),
    ref: ref.optional(), info: notes.info.optional(), zone: notes.zone.optional(), endZone: notes.zone.optional(), refs: refs.optional(), override,
  }),
  z.strictObject({
    op: z.literal("edit-plan"), plan: key, date: date.optional(), end: date.nullable().optional(),
    time: time.nullable().optional(), endTime: time.nullable().optional(),
    confirmed: z.boolean().optional(), ref: ref.nullable().optional(), info: notes.info.nullable().optional(),
    zone: notes.zone.nullable().optional(), endZone: notes.zone.nullable().optional(), override,
  }),
  z.strictObject({
    op: z.literal("propose"), item: key.optional(), add: added.optional(), plan: key.optional(), proposal: key.optional(), remove: z.literal(true).optional(),
    date: date.optional(), end: date.nullable().optional(), time: time.nullable().optional(), endTime: time.nullable().optional(),
    zone: notes.zone.nullable().optional(), endZone: notes.zone.nullable().optional(),
    note: text(300).nullable().optional(), option: text(40).nullable().optional(), message: z.number().int().positive().optional(),
  }),
  z.strictObject({ op: z.literal("accept"), proposals: z.array(key).min(1).max(maxProposals), override }),
  z.strictObject({ op: z.literal("dismiss"), proposals: z.array(key).min(1).max(maxProposals), undo: z.literal(true).optional() }),
  z.strictObject({ op: z.literal("allow"), plan: key, warnings: z.array(text(300)).min(1).max(10) }),
  z.strictObject({ op: z.literal("attach"), item: key, refs }),
  z.strictObject({ op: z.literal("detach"), item: key, ref: z.string().min(1).max(2100) }),
  z.strictObject({ op: z.literal("remove-plan"), plan: key, override }),
]);
const request = z.object({ ops: z.array(op).min(1).max(100) });
type Op = z.infer<typeof op>;

type Result = { list?: string; item?: string; plan?: string; proposal?: string; plans?: string[]; undo?: string };
type ListRow = Pick<List, "id" | "name" | "kind"> & { position?: number; track_done: number; type: ItemType; layout: ListLayout };
type ItemRow = Pick<ListItem, "id" | "n" | "key" | "name" | "state" | "author" | "at"> & {
  list: string;
  fields: string;
  done: number;
  source: string | null;
  type: ItemType | null;
  manual_fields: string | null;
  suggested: number;
  trashed: number;
};
/** `plans` is only on lists deleted while that still took them off the itinerary. */
type ListArchive = { list: ListRow; items: ItemRow[]; plans?: PlanRow[] };
/** A proposal from before a plan took it over, and its ID since, unless the plan had all it asked for. */
type Adopted = { row: ProposalRow; now?: string };
/** Where a deleted item was. The item itself stays, with its votes. Merged items also name the item that survived. */
type ItemArchive = { item: ItemRow; plans: PlanRow[]; proposals?: string[]; adopted?: Adopted[]; into?: string };
type PlanArchive = { plan: PlanRow };
type PlanRow = Pick<Plan, "id" | "at"> & { item: string; times: string; confirmed: number; ref: string | null; author: string };
type ProposalRow = Pick<Proposal, "id" | "item" | "at"> & { plan: string | null; times: string | null; note: string | null; option: string | null; author: string; dismissed: number; message: number | null };
type Planned = { item: ItemRow; plan: Plan };
type Draft = { name: string; key?: string; source?: string; type?: ItemType; suggested?: boolean; fields: Record<string, unknown> };

/** A task is there to be ticked off, on any list. */
const tracksDone = (list: Pick<ListRow, "track_done" | "type">, type: string | null | undefined) => !!list.track_done || (type ?? list.type) === "task";
/** Where items live that are only on the itinerary. */
const noList: ListRow = { id: "", name: "Itinerary", kind: "several", track_done: 0, type: defaultItemType, layout: "cards" };
/**
 * Messages and pages point at items by ID, so an item is never removed. Deleting one leaves it here: on no list and in the
 * dumpster, where only its ID finds it.
 */
const isDeleted = (item: Pick<ItemRow, "list" | "trashed">) => item.list === noList.id && !!item.trashed;
const notDeleted = "NOT (list='' AND trashed=1)";
const logShown = 100;
// Every change sends the whole trip to everyone, so this stays short.
const listLogShown = 50;

export const tripOff = "Trip planning is off in this workspace. A person can switch it on in workspace settings.";

const zones = new Map<string, string>();
/** The time zone at a position. */
function zoneAt({ lat, lng }: Pick<ItemFields, "lat" | "lng">) {
  if (lat === undefined || lng === undefined) return;
  const spot = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  let zone = zones.get(spot);
  if (!zone) {
    if (zones.size > 5000) zones.clear();
    zones.set(spot, zone = tzLookup(lat, lng));
  }
  return zone;
}

// The browser only has a window of chat history. Count each link once per item and message.
function addDiscussions(store: Store, items: ListItem[]) {
  if (!items.length) return;
  const byId = new Map(items.map(item => [item.id, item]));
  let emoji: ReturnType<Store["emoji"]> | undefined;
  type Linked = { seq: number; channel: string; thread: number | null; author: string; at: number; text: string };
  for (const { text, thread, ...message } of store.sql<Linked>(`SELECT seq,channel,thread,author,at,text FROM messages WHERE ${itemLinkFilter} ORDER BY seq DESC`)) {
    const links = text.matchAll(/(?:[?&]item=|\/-\/(?:lists|itinerary)\/)([a-f0-9]{16})\b/g);
    for (const id of new Set(Array.from(links, match => match[1]))) {
      const item = byId.get(id);
      if (!item || item.refs?.some(ref => ref.message === message.seq)) continue;
      item.discussion ??= { count: 0, recent: [] };
      if (++item.discussion.count <= 3) {
        emoji ??= store.emoji();
        item.discussion.recent.push({
          ...message, ...(thread && { thread }),
          snippet: messageSnippet({ text, deleted: false, files: [] }, 140, false, value => replaceStandardEmoji(value, emoji)),
        });
      }
    }
  }
}

export function tripState(store: Store, member: string): Trip {
  const { sql } = store;
  const votes = new Map<string, Record<string, VoteLevel>>();
  // The votes of someone who left stop counting, and count again if they come back.
  for (const vote of sql<{ item: string; member: string; level: VoteLevel }>(
    "SELECT item,member,level FROM list_votes WHERE member NOT IN (SELECT id FROM members WHERE removed=1)",
  )) {
    const tally = votes.get(vote.item) ?? {};
    tally[vote.member] = vote.level;
    votes.set(vote.item, tally);
  }
  const listRows = sql<ListRow>("SELECT id,name,kind,track_done,type,layout FROM lists ORDER BY position, rowid");
  const listTypes = new Map(listRows.map(list => [list.id, list.type]));
  const plans = Map.groupBy(sql<PlanRow>("SELECT * FROM plans ORDER BY rowid"), plan => plan.item);
  const proposals = proposalsOf(store), proposed = new Set(proposals.map(({ item }) => item));
  const lists = new Map(listRows.map(list => [list.id, list]));
  const items = new Map<string, ListItem[]>();
  const places = new Map<string, number>(), pointed = new Set<number>();
  for (const { list, fields, source, done, suggested, trashed, type: own, manual_fields, ...row } of sql<ItemRow>("SELECT * FROM list_items ORDER BY n")) {
    const group = items.get(list) ?? [];
    const type = own ?? listTypes.get(list) ?? defaultItemType;
    const scheduled = plans.get(row.id)?.map(planOf);
    const manualFields = parseManual(manual_fields), saved = JSON.parse(fields) as ItemFields;
    const zone = zoneAt(saved);
    // What someone only suggests is no place people go to.
    if (zone && !trashed && !suggested) places.set(zone, (places.get(zone) ?? 0) + 1);
    for (const { message } of saved.refs ?? []) if (message) pointed.add(message);
    group.push({
      ...saved,
      ...row,
      type,
      ...((scheduled || proposed.has(row.id)) && zone && { zone }),
      ...(scheduled && { plans: scheduled }),
      ...(source && { source }),
      ...(suggested && { suggested: true as const }),
      ...(trashed && { trashed: true as const }),
      ...(manualFields.length && { manualFields }),
      ...(done && tracksDone(lists.get(list) ?? noList, type) ? { done: true } : {}),
      votes: votes.get(row.id) ?? {},
    });
    items.set(list, group);
  }
  addDiscussions(store, [...items.values()].flat());
  const unlisted = items.get(noList.id);
  for (const { message } of proposals) if (message) pointed.add(message);
  const dates = tripDates(store);
  const zone = [...places].sort((a, b) => b[1] - a[1])[0]?.[0];
  const messages = [...pointed].flatMap(seq => store.live(seq) ?? []);
  const read = (table: string, limit: number) =>
    sql<{ n: number; at: number; author: string; entry: string }>(`SELECT * FROM ${table} ORDER BY n DESC LIMIT ?`, limit)
      .map(({ entry, author, ...row }): LogEntry => ({ ...JSON.parse(entry), ...row, by: author }));
  const log = read("trip_log", logShown), listLog = read("list_log", listLogShown);
  return {
    ...(dates && { dates }),
    ...(zone && { zone }),
    ...(messages.length && { messages }),
    ...(unlisted && { unlisted }),
    ...(proposals.length && { proposals }),
    ...(log.length && { log }),
    ...(listLog.length && { listLog }),
    lists: listRows.map(({ track_done, layout, ...list }) => ({
      ...list,
      ...(track_done ? { trackDone: true } : {}),
      ...(layout && layout !== "cards" ? { layout } : {}),
      items: items.get(list.id) ?? [],
    })),
    seen: sql<{ seen: number }>("SELECT seen FROM list_reads WHERE member=?", member)[0]?.seen ?? 0,
  };
}

/** Whether these operations can delete a list or bring one back. */
export function needsAdmin(input: unknown) {
  const { ops } = (input ?? {}) as { ops?: unknown };
  return Array.isArray(ops) && ops.some(next => next?.op === "remove-list" || next?.op === "undo");
}

/** Applies each operation in order, all of it or nothing. `notify` runs once if anything changed, even when a later operation fails. */
export function updateLists(store: Store, actor: Member, input: unknown, notify: (personal: boolean) => void, admin = false) {
  requireThat(store.setting("trip"), tripOff, 403);
  const { ops } = parse(request, input);
  const results: Result[] = [];
  try {
    for (const next of ops) {
      try {
        results.push(store.atomic(() => apply(store, actor, next, admin)));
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

function apply(store: Store, actor: Member, next: Op, admin: boolean): Result {
  const { sql } = store;
  switch (next.op) {
    case "add-list": {
      requireThat(sql<{ total: number }>("SELECT count(*) AS total FROM lists")[0].total < 40, "This workspace already has 40 lists.");
      const list = id();
      const position = sql<{ next: number }>("SELECT coalesce(max(position) + 1, 0) AS next FROM lists")[0].next;
      sql(
        "INSERT INTO lists(id,name,kind,position,track_done,type,layout) VALUES(?,?,?,?,?,?,?)",
        // A list of things to do is for ticking them off.
        list, next.name, next.kind, position, (next.trackDone ?? next.type === "task") ? 1 : 0, next.type ?? defaultItemType, next.layout ?? "cards",
      );
      recordList(store, actor, { action: "add-list", name: next.name, list: next.name });
      store.bump();
      return { list };
    }
    case "edit-list": {
      const list = listRow(store, next.list);
      return saveList(store, actor, list, {
        name: next.name ?? list.name, kind: next.kind ?? list.kind,
        track_done: Number(next.trackDone ?? list.track_done), type: next.type ?? list.type,
        layout: next.layout ?? list.layout,
      }, next.override);
    }
    case "remove-list": {
      requireThat(admin, "Only an admin can delete a list.", 403);
      const list = sql<ListRow>("SELECT id,name,kind,position,track_done,type,layout FROM lists WHERE id=?", next.list)[0];
      requireThat(list, "List not found. Read workspace_state.trip for the current lists.", 404);
      const rows = sql<ItemRow>("SELECT * FROM list_items WHERE list=? ORDER BY n", list.id);
      const undo = store.archive.save(
        "delete", { kind: "list", entity: list.id, title: list.name, by: actor.id }, { list, items: rows } satisfies ListArchive,
      );
      // What is on the itinerary stays there.
      for (const row of rows) place(store, row, noList, plansOf(store, row).length ? {} : { trashed: 1, state: "idea" });
      sql("DELETE FROM lists WHERE id=?", list.id);
      recordList(store, actor, { action: "delete-list", name: list.name, list: list.name });
      store.bump();
      return { list: list.id, undo };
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
      const { op: _, list, name, key, source, type, state, done, override, ...rest } = next;
      const target = listRow(store, list);
      // Refuse before saving, so a refused operation leaves nothing behind.
      if (state) allowState(target, state);
      if (done !== undefined) requireThat(tracksDone(target, type), "Enable Mark as done on this list before marking items done.");
      const item = keep(store, actor, save(store, actor, target, { name, key, source, type, fields: rest }, true, override));
      if (state && state !== item.state) setState(store, actor, item, state);
      if (done !== undefined) setDone(store, actor, item, done);
      return { item: item.id };
    }
    case "edit-item": {
      const item = itemRow(store, next.item);
      const { op: _, item: __, name = item.name, type = item.type, override, ...patch } = next;
      const fields = mergeFields(JSON.parse(item.fields), patch, type ?? listRow(store, item.list).type);
      saveItem(store, actor, item, { name, type, fields: JSON.stringify(fields) }, override);
      return { item: item.id };
    }
    case "keep-item": {
      const item = itemRow(store, next.item);
      const list = next.list ?? (item.list || listFor(store, typeOf(store, item)));
      if (list && list !== item.list) apply(store, actor, { op: "move-item", item: item.id, list }, admin);
      keep(store, actor, itemRow(store, item.id));
      return { item: item.id, ...(list && { list }) };
    }
    case "move-item": {
      const item = itemRow(store, next.item);
      const target = listRow(store, next.list);
      if (item.list === target.id) return { item: item.id };
      const conflict = find(store, target.id, ownKey(item));
      requireThat(!conflict, `"${target.name}" already has "${conflict?.name}".`);
      const from = listRow(store, item.list);
      place(store, item, target, { state: fitState(store, target, item.state), ...(isDeleted(item) && { trashed: 0 }) });
      recordList(store, actor, {
        action: "move-item",
        name: item.name,
        item: item.id,
        list: target.name,
        ...(from.id && { before: from.name }),
      });
      store.bump();
      return { item: item.id };
    }
    case "merge-items": {
      const from = itemRow(store, next.from);
      const into = itemRow(store, next.into);
      requireThat(from.id !== into.id, "Choose two different items to merge.");
      const intoList = listRow(store, into.list);
      const intoType = into.type ?? intoList.type;
      const fromType = from.type ?? listRow(store, from.list).type;
      const archived: ItemArchive = { ...snapshot(store, from), into: into.id };
      if (fromType !== intoType) retype(store, actor, [from], intoType, next.override);
      // Copy votes from the duplicate only where that member hasn't already voted on the survivor.
      sql("INSERT OR IGNORE INTO list_votes(item,member,level) SELECT ?,member,level FROM list_votes WHERE item=?", into.id, from.id);
      sql("UPDATE plans SET item=? WHERE item=?", into.id, from.id);
      sql("UPDATE proposals SET item=? WHERE item=?", into.id, from.id);
      const intoFields = JSON.parse(into.fields) as Record<string, unknown>;
      const fromFields = JSON.parse(from.fields) as Record<string, unknown>;
      const filled = fillMissing(intoFields, fromFields, intoType);
      const manual = new Set(parseManual(into.manual_fields));
      for (const field of parseManual(from.manual_fields)) {
        if (filled.added.includes(field)) manual.add(field);
      }
      const nextState = into.state === "idea" && from.state !== "idea" ? fitState(store, intoList, from.state) : into.state;
      const nextDone = into.done || from.done ? 1 : 0;
      // What people already kept stays kept.
      const suggested = into.suggested && from.suggested ? 1 : 0;
      const trashed = into.trashed && from.trashed ? 1 : 0;
      const nextSource = into.source ?? from.source;
      sql(
        "UPDATE list_items SET fields=?,state=?,done=?,source=?,manual_fields=?,suggested=?,trashed=? WHERE id=?",
        JSON.stringify(filled.fields), nextState, nextDone, nextSource, serializeManual(manual), suggested, trashed, into.id,
      );
      archived.adopted = plansOf(store, into).flatMap(plan => adoptProposals(store, plan.id));
      store.archive.save("merge", itemSubject(from, actor), archived);
      place(store, from, noList, { trashed: 1, state: "idea" });
      recordItem(store, actor, into, { action: "merge", before: from.name });
      store.bump();
      return { item: into.id };
    }
    case "set-state":
      setState(store, actor, itemRow(store, next.item), next.state);
      return { item: next.item };
    case "set-done": {
      const item = itemRow(store, next.item);
      const list = listRow(store, item.list);
      requireThat(tracksDone(list, item.type), "Enable Mark as done on this list before marking items done.");
      setDone(store, actor, item, next.done);
      return { item: item.id };
    }
    case "set-trashed": {
      const item = itemRow(store, next.item);
      // A deleted item goes back to a list for its kind.
      if (isDeleted(item) && !next.trashed) return apply(store, actor, { op: "keep-item", item: item.id }, admin);
      setTrashed(store, actor, item, next.trashed);
      return { item: item.id };
    }
    case "remove-item": {
      const item = itemRow(store, next.item);
      if (isDeleted(item) && !plansOf(store, item).length) return { item: item.id };
      const archived = snapshot(store, item);
      unschedule(store, actor, item, next.override);
      const undo = store.archive.save("delete", itemSubject(item, actor), archived);
      place(store, item, noList, { trashed: 1, state: "idea" });
      recordItem(store, actor, item, { action: "delete" });
      store.bump();
      return { item: item.id, undo };
    }
    case "undo": {
      const entry = store.archive.find(next.undo);
      requireThat(entry?.op === "delete" && (entry.kind === "item" || entry.kind === "list"), "Nothing left to undo.", 404);
      requireThat(entry.kind === "item" || admin || entry.by === actor.id, "Only an admin can restore a list.", 403);
      return restoreTrip(store, actor, entry);
    }
    case "vote": {
      const voter = voterId(store, actor);
      requireThat(!next.item !== !next.add, "Supply either item or add.");
      let item = next.item ? itemRow(store, next.item) : undefined;
      if (next.add) {
        const { list, name, key, source, type, ...rest } = next.add;
        // Clearing a vote on something nobody added leaves the list alone.
        if (!next.level && !find(store, list, itemKey({ key, href: rest.href, name }))) return {};
        item = save(store, { id: voter }, listRow(store, list), { name, key, source, type, fields: rest }, false);
      }
      if (next.level && !item!.trashed) item = keep(store, { id: voter }, item!);
      const { id } = item!;
      if (next.level) sql("INSERT OR REPLACE INTO list_votes(item,member,level) VALUES(?,?,?)", id, voter, next.level);
      else sql("DELETE FROM list_votes WHERE item=? AND member=?", id, voter);
      // The vote itself shows as the person's. Only here does it show that their agent cast it.
      if (actor.id !== voter)
        recordItem(store, actor, item!, { action: "vote", member: voter, after: next.level ? voteLabels[next.level] : undefined });
      store.bump();
      return { item: id };
    }
    case "seen": {
      const reader = voterId(store, actor);
      sql(
        "INSERT INTO list_reads(member,seen) VALUES(?,?) ON CONFLICT(member) DO UPDATE SET seen=max(seen,excluded.seen)",
        reader, store.seq(),
      );
      return {};
    }
    case "set-dates": {
      const { dates } = next, before = tripDates(store);
      const isBackwards = dates && (dates.end < dates.start || (dates.end === dates.start && dates.startTime && dates.endTime && dates.endTime < dates.startTime));
      requireThat(!isBackwards, "The trip has to end after it starts.");
      if (before?.start === dates?.start && before?.end === dates?.end && before?.startTime === dates?.startTime && before?.endTime === dates?.endTime) return {};
      requireThat(!dates || daysBetween(dates.start, dates.end) <= maxDays, "A trip can last up to a year.");
      store.setSetting("trip_dates", dates && JSON.stringify(dates));
      record(store, actor, { action: "dates", before: before && formatDates(before), after: dates ? formatDates(dates) : undefined });
      store.bump();
      return {};
    }
    case "schedule": {
      const { op: _, item: __, add, confirmed, ref, info, zone, endZone, refs, override, ...times } = next;
      requireThat(!next.item !== !add, "Supply either item or add.");
      const target = add?.list ? listRow(store, add.list) : noList;
      let item = next.item
        ? itemRow(store, next.item)
        : find(store, target.id, itemKey({ key: add!.key, href: add!.href as string | undefined, name: add!.name }));
      const type = add?.type ?? item?.type ?? (item ? listRow(store, item.list) : target).type;
      // Scheduling the same thing again on the same day refines that plan. Two times on one day are two plans.
      const same = item && samePlan(store, item, times);
      if (!same) {
        checkNewPlan(store, movePlan(undefined, times, type), type);
      }
      if (add) {
        const { list: _, name, key, source, type, ...rest } = add;
        item = save(store, actor, target, { name, key, source, type, fields: rest }, true, override);
      }
      if (refs) item = attach(store, actor, item!, refs);
      if (same) return editPlan(store, actor, { ...times, confirmed, ref, info, zone, endZone, plan: same.id, override });
      item = keep(store, actor, item!);
      const plan: Plan = {
        ...movePlan(undefined, times, type), id: id(), by: actor.id, at: store.now(),
        ...(confirmed && { confirmed }), ...planNotes({ ref, info, zone, endZone }),
      };
      writePlan(store, item!.id, plan);
      adoptProposals(store, plan.id);
      record(store, actor, { action: "schedule", name: item!.name, item: item!.id, after: formatPlan(plan) });
      if (confirmed) settle(store, actor, item!, plan);
      store.bump();
      return { item: item!.id, plan: plan.id };
    }
    case "edit-plan":
      return editPlan(store, actor, next);
    case "propose":
      return propose(store, actor, next);
    case "accept":
      return accept(store, actor, next.proposals, next.override);
    case "dismiss": {
      const wantedIds = [...new Set(next.proposals)], known = wantedIds.filter(wanted => sql("SELECT 1 FROM proposals WHERE id=?", wanted).length);
      // One whose plan is gone since can't come back, which is no reason to keep the others.
      for (const wanted of next.undo && known.length ? known : wantedIds) {
        const { item, ...row } = proposalRow(store, wanted, true), proposal = proposalOf(row);
        if (Boolean(row.dismissed) === !next.undo) continue;
        sql("UPDATE proposals SET dismissed=? WHERE id=?", next.undo ? 0 : 1, row.id);
        const before = row.plan && formatPlan(planRow(store, row.plan).plan), after = proposal.times && formatPlan(proposal.times);
        // Taking it back leaves no trace of either.
        if (next.undo) sql("DELETE FROM trip_log WHERE n=(SELECT max(n) FROM trip_log WHERE json_extract(entry,'$.action')='dismiss' AND json_extract(entry,'$.item')=? AND author=?)", item.id, actor.id);
        else record(store, actor, { action: "dismiss", name: item.name, item: item.id, ...(before && { before }), ...(after && { after }) });
        const since = next.undo && proposal.times && (row.plan ?? samePlan(store, item, proposal.times)?.id);
        if (since) adoptProposals(store, since);
      }
      store.bump();
      return {};
    }
    case "allow": {
      const { item, plan } = planRow(store, next.plan);
      writePlan(store, item.id, { ...plan, ok: [...new Set([...(plan.ok ?? []), ...next.warnings])].slice(-10) });
      store.bump();
      return { item: item.id, plan: plan.id };
    }
    case "attach":
      return { item: attach(store, actor, itemRow(store, next.item), next.refs).id };
    case "detach": {
      const item = itemRow(store, next.item), refs = refsOf(item), kept = refs.filter(ref => refKey(ref) !== next.ref);
      requireThat(kept.length < refs.length, "That is no longer attached.", 404);
      return { item: saveRefs(store, actor, item, kept).id };
    }
    case "remove-plan": {
      const { item, plan } = planRow(store, next.plan);
      guard([{ item, plan }], next.override);
      store.archive.save("delete", planSubject(item, plan, actor), {
        plan: sql<PlanRow>("SELECT * FROM plans WHERE id=?", plan.id)[0],
      } satisfies PlanArchive);
      dropPlan(store, actor, item, plan);
      store.bump();
      return { item: item.id };
    }
  }
}

// Votes and read markers always belong to a person: an agent acts on behalf of its human owner.
function voterId(store: Store, actor: Member) {
  if (actor.kind === "human") return actor.id;
  return store.owner(actor.id, "Only people and their agents can vote.").id;
}

function listRow(store: Store, list: string) {
  if (list === noList.id) return noList;
  const row = store.sql<ListRow>("SELECT id,name,kind,track_done,type,layout FROM lists WHERE id=?", list)[0];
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

/** What adding this again would find, also as another address of the same stay. */
function findDraft(store: Store, list: string, { key, href, name }: { key?: string; href?: unknown; name: string }) {
  return find(store, list, itemKey({ key, href: href as string | undefined, name })) ?? (key ? undefined : findStay(store, href as string | undefined, list));
}

const awayPrefix = (item: Pick<ItemRow, "id">) => `${item.id}:`;
/** What it is called on a list, even while something else has that name. */
const ownKey = (item: ItemRow) => item.key.startsWith(awayPrefix(item)) ? item.key.slice(awayPrefix(item).length) : item.key;
/** Moves an item, keeping its type. A deleted one leaves its key to whatever is added next. */
function place(store: Store, item: ItemRow, list: ListRow, change: Partial<Pick<ItemRow, "type" | "state" | "suggested" | "trashed">> = {}): ItemRow {
  const type = typeOf(store, item), key = ownKey(item);
  const next = { ...item, type: type === list.type ? null : type, ...change, list: list.id };
  const holder = find(store, list.id, key);
  next.key = isDeleted(next) || (holder && holder.id !== item.id) ? awayPrefix(item) + key : key;
  store.sql(
    "UPDATE list_items SET list=?,key=?,type=?,state=?,suggested=?,trashed=? WHERE id=?",
    next.list, next.key, next.type, next.state, next.suggested, next.trashed, item.id,
  );
  return next;
}

const refsOf = (item: ItemRow) => (JSON.parse(item.fields) as ItemFields).refs ?? [];
function saveRefs(store: Store, actor: Pick<Member, "id">, item: ItemRow, refs: ItemRef[]) {
  const { refs: _, ...fields } = JSON.parse(item.fields) as ItemFields;
  return saveItem(store, actor, item, { fields: JSON.stringify({ ...fields, ...(refs.length && { refs }) }) });
}
/** Points an item at what people will need for it. Each thing is checked, and only once on it, under its newest label. */
function attach(store: Store, actor: Pick<Member, "id">, item: ItemRow, added: z.infer<typeof refs>) {
  const next = new Map(refsOf(item).map(ref => [refKey(ref), ref]));
  for (const { file: wanted, ...ref } of added) {
    let saved: ItemRef = ref;
    if (ref.message) {
      const message = store.live(ref.message);
      requireThat(message, `Message ${ref.message} doesn’t exist or was deleted.`, 404);
      const file = wanted && message.files.find(({ key, name }) => key === wanted || name === wanted);
      requireThat(!wanted || file, `Message ${ref.message} has no file “${wanted}”. ${message.files.length ? `It has ${message.files.map(({ name }) => name).join(", ")}.` : "It has none."}`, 404);
      if (file) saved = { ...ref, file };
    } else requireThat(!wanted, "Name the message the file is on.");
    if (ref.page) requireThat(store.sql("SELECT 1 FROM artifacts WHERE id=? LIMIT 1", ref.page).length, "Page not found.", 404);
    const known = next.get(refKey(saved));
    next.set(refKey(saved), { ...known, ...saved });
  }
  return saveRefs(store, actor, item, [...next.values()]);
}
/** Puts files someone uploaded on an item. */
export function attachFiles(store: Store, actor: Pick<Member, "id">, id: string, files: ItemRef["file"][]) {
  const item = itemRow(store, id);
  saveRefs(store, actor, item, [...refsOf(item), ...files.map(file => ({ file }))]);
}

const maxDays = 366;
const maxItems = 1500;
function tripDates(store: Store): TripDates | undefined {
  const saved = store.setting("trip_dates");
  return saved ? JSON.parse(saved) : undefined;
}
function planOf(row: PlanRow): Plan {
  return {
    id: row.id, ...JSON.parse(row.times), ...(row.confirmed && { confirmed: true as const }),
    ...(row.ref && { ref: row.ref }), by: row.author, at: row.at,
  };
}
function typeOf(store: Store, item: ItemRow) {
  return item.type ?? listRow(store, item.list).type;
}
function plansOf(store: Store, item: ItemRow) {
  return store.sql<PlanRow>("SELECT * FROM plans WHERE item=? ORDER BY rowid", item.id).map(planOf);
}
/** Two times on one day are two visits. */
const isSameVisit = (a: PlanTimes, b: PlanTimes) => a.date === b.date && (!a.time || !b.time || a.time === b.time);
function samePlan(store: Store, item: ItemRow, times: PlanTimes) {
  return plansOf(store, item).find(plan => isSameVisit(plan, times));
}
function planRow(store: Store, plan: string) {
  const row = store.sql<PlanRow>("SELECT * FROM plans WHERE id=?", plan)[0];
  requireThat(row, "That is no longer on the itinerary.", 404);
  const item = itemRow(store, row.item);
  return { item, plan: planOf(row) };
}
function writePlan(store: Store, item: string, { id, by, at, confirmed, ref, ...times }: Plan) {
  store.sql(
    `INSERT INTO plans(id,item,times,confirmed,ref,author,at) VALUES(?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET times=excluded.times,confirmed=excluded.confirmed,ref=excluded.ref`,
    id, item, JSON.stringify(times), confirmed ? 1 : 0, ref ?? null, by, at,
  );
}
/** Whether a plan is already what someone proposes. */
const isDone = (plan: Plan, next: Partial<Plan> & PlanTimes) => sameTimes(next, plan) && next.zone === plan.zone && next.endZone === plan.endZone;
/** What waits to be added when something is planned for the same visit becomes a change to that plan, and any change that asks for nothing else is done. Returns what they were and what they are called now. */
function adoptProposals(store: Store, planned: string): Adopted[] {
  const { item, plan } = planRow(store, planned), type = typeOf(store, item), adopted: Adopted[] = [];
  const waiting = store.sql<ProposalRow>("SELECT * FROM proposals WHERE item=? AND (plan IS NULL OR plan=?) AND dismissed=0 AND times IS NOT NULL ORDER BY plan IS NULL", item.id, plan.id)
    .map(row => ({ ...row, asked: JSON.parse(row.times!) as ProposedTimes })).filter(({ asked }) => isSameVisit(asked, plan));
  // Without a time of its own the plan can only be one of the visits that day.
  const time = plan.time ?? waiting.find(({ asked }) => asked.time)?.asked.time;
  for (const { asked, ...row } of waiting) {
    if (!isSameVisit(asked, { ...plan, time })) continue;
    const next = { ...movePlan(plan, asked, type), ...planNotes({ zone: asked.zone, endZone: asked.endZone }) };
    if (isDone(plan, row.plan ? proposedPlan(plan, asked, type) : { zone: plan.zone, endZone: plan.endZone, ...next })) {
      store.sql("DELETE FROM proposals WHERE id=?", row.id);
      adopted.push({ row });
    } else if (!row.plan) {
      // A new ID, since a yes on its way was to adding it.
      const now = id();
      store.sql("UPDATE proposals SET id=?,plan=?,times=? WHERE id=?", now, plan.id, JSON.stringify(next), row.id);
      adopted.push({ row, now });
    }
  }
  return adopted;
}
function insertProposal(store: Store, { id, item, plan, times, note, option, author, at, message }: Omit<ProposalRow, "dismissed">) {
  // One archived before proposals had a message has none.
  store.sql("INSERT INTO proposals(id,item,plan,times,note,option,author,at,message) VALUES(?,?,?,?,?,?,?,?,?)", id, item, plan, times, note, option, author, at, message ?? null);
}
function checkTimes(plan: PlanTimes, type: ItemType) {
  requireThat(!plan.end || plan.end > plan.date, itemType(type).span === "nights" ? "Check-out has to be after check-in." : "It has to end after it starts.");
  requireThat(!plan.end || daysBetween(plan.date, plan.end) <= maxDays, "One plan can last up to a year.");
}
function checkNewPlan(store: Store, plan: PlanTimes, type: ItemType) {
  checkTimes(plan, type);
  requireThat(store.sql<{ total: number }>("SELECT count(*) AS total FROM plans")[0].total < 500, "This itinerary already has 500 plans.");
}
type Change = Omit<LogEntry, "n" | "at" | "by">;
function record(store: Store, actor: Pick<Member, "id">, entry: Change) {
  store.sql("INSERT INTO trip_log(at,author,entry) VALUES(?,?,?)", store.now(), actor.id, JSON.stringify(entry));
}
function recordList(store: Store, actor: Pick<Member, "id">, entry: Change) {
  store.sql("INSERT INTO list_log(at,author,entry) VALUES(?,?,?)", store.now(), actor.id, JSON.stringify(entry));
}
/** Something only on the itinerary has no list whose history it could be in. */
function setDone(store: Store, actor: Pick<Member, "id">, item: ItemRow, done: boolean) {
  if (done && !item.trashed) keep(store, actor, item);
  if (Boolean(item.done) === done) return;
  store.sql("UPDATE list_items SET done=? WHERE id=?", done ? 1 : 0, item.id);
  recordItem(store, actor, item, { action: done ? "done" : "undone" });
  store.bump();
}
function setTrashed(store: Store, actor: Pick<Member, "id">, item: ItemRow, trashed: boolean) {
  if (Boolean(item.trashed) === trashed) return;
  if (trashed) {
    // A trashed item gives up its pick/backup slot so it doesn't stay the winner from the dumpster.
    store.sql("UPDATE list_items SET trashed=1, state='idea' WHERE id=?", item.id);
    recordItem(store, actor, item, { action: "trash" });
  } else {
    place(store, item, listRow(store, item.list), { type: item.type, trashed: 0, suggested: 0 });
    recordItem(store, actor, item, { action: "restore" });
  }
  store.bump();
}
function recordItem(store: Store, actor: Pick<Member, "id">, item: ItemRow, entry: Change) {
  if (item.list) recordList(store, actor, { name: item.name, item: item.id, list: listRow(store, item.list).name, ...entry });
}

// Set in stone means one deliberate yes, in the same operation, for each thing it would change.
function guard(planned: Planned[], override?: boolean) {
  const confirmed = planned.filter(({ plan }) => plan.confirmed);
  requireThat(override || !confirmed.length, confirmed.map(({ item, plan }) => confirmedNotice(item.name, plan)).join(" "), 409);
}
/** Another type can need other dates, such as a night for what turns out to be a stay. */
function retype(store: Store, actor: Pick<Member, "id">, items: ItemRow[], type: ItemType, override?: boolean) {
  const changed = items.flatMap(item => plansOf(store, item).map(plan => ({ item, plan, times: movePlan(undefined, plan, type) })))
    .filter(({ plan, times }) => !sameTimes(plan, times));
  guard(changed, override);
  for (const { item, plan, times } of changed) {
    const { id, by, at, confirmed } = plan;
    const next: Plan = { id, by, at, confirmed, ...planNotes(plan), ...times };
    writePlan(store, item.id, next);
    archivePlanEdit(store, actor, item, plan, next);
    record(store, actor, {
      action: "move", name: item.name, item: item.id, before: formatPlan(plan), after: formatPlan(times), ...(confirmed && { confirmed }),
    });
  }
}
function editPlan(store: Store, actor: Member, edit: Omit<Extract<Op, { op: "edit-plan" }>, "op">): Result {
  const { item, plan } = planRow(store, edit.plan);
  const { plan: _, override, confirmed = Boolean(plan.confirmed), ref, info, zone, endZone, ...patch } = edit;
  const type = typeOf(store, item);
  const times = movePlan(plan, patch, type);
  checkTimes(times, type);
  const changed = Object.entries({ ref, info, zone, endZone }).filter(([, value]) => value !== undefined);
  const notes = planNotes({ ...plan, ...Object.fromEntries(changed.map(([name, value]) => [name, value ?? undefined])) });
  // Another zone moves it as much as another hour does.
  const own = type === "travel" ? undefined : zoneAt(JSON.parse(item.fields) as ItemFields);
  const zones = (of: Partial<Plan>) => [of.zone ?? own, of.endZone ?? (type === "travel" ? undefined : of.zone ?? own)];
  const next = zones(notes), moved = !sameTimes(times, plan) || zones(plan).some((zone, i) => zone && zone !== next[i]);
  // Adding a number, or a zone nobody knew yet, changes nothing about the booking.
  if (moved || (plan.confirmed && !confirmed) || (plan.ref && notes.ref !== plan.ref)) guard([{ item, plan }], override);
  return savePlan(store, actor, item, plan, {
    // On another day a warning means something else, even in the same words.
    ...(!moved && plan.ok && { ok: plan.ok }),
    ...times, id: plan.id, by: plan.by, at: plan.at, ...(confirmed && { confirmed: true }), ...notes,
  });
}
function savePlan(store: Store, actor: Member, item: ItemRow, plan: Plan, next: Plan, restored = false): Result {
  const { confirmed, ref } = next;
  const moved = !sameTimes(next, plan);
  const result = { item: item.id, plan: plan.id };
  const rezoned = next.zone !== plan.zone || next.endZone !== plan.endZone;
  if (!moved && !rezoned && Boolean(confirmed) === Boolean(plan.confirmed) && ref === plan.ref && next.info === plan.info) return result;
  writePlan(store, item.id, next);
  if (moved || rezoned) adoptProposals(store, plan.id);
  archivePlanEdit(store, actor, item, plan, next, restored);
  const about = { name: item.name, item: item.id };
  if (moved) record(store, actor, {
    ...about, action: "move", before: formatPlan(plan), after: formatPlan(next), ...(plan.confirmed && { confirmed: true }),
  });
  if (ref !== plan.ref) record(store, actor, { ...about, action: "ref", before: plan.ref, after: ref });
  if (next.info !== plan.info) record(store, actor, { ...about, action: "info", ...(next.info && { after: next.info.slice(0, 120) }) });
  if (rezoned) record(store, actor, { ...about, action: "zone" });
  if (confirmed && !plan.confirmed) settle(store, actor, item, next);
  if (!confirmed && plan.confirmed) record(store, actor, { ...about, action: "reopen" });
  store.bump();
  return result;
}
/** Something booked is also what its list was deciding on. */
function settle(store: Store, actor: Member, item: ItemRow, plan: Plan) {
  record(store, actor, { action: "confirm", name: item.name, item: item.id, after: formatPlan(plan) });
  if (item.list && item.state !== "pick") setState(store, actor, item, "pick");
}
function dropPlan(store: Store, actor: Member, item: ItemRow, plan: Plan) {
  store.sql("DELETE FROM plans WHERE id=?", plan.id);
  store.sql("DELETE FROM proposals WHERE plan=?", plan.id);
  record(store, actor, {
    action: "remove", name: item.name, item: item.id, before: formatPlan(plan), ...(plan.confirmed && { confirmed: true }),
  });
}
/** Takes an item off the itinerary before it is deleted, or refuses before touching anything. */
function unschedule(store: Store, actor: Member, item: ItemRow, override?: boolean) {
  const plans = plansOf(store, item);
  guard(plans.map(plan => ({ item, plan })), override);
  for (const plan of plans) dropPlan(store, actor, item, plan);
}

const proposalOf = ({ id, plan, times, note, option, author: by, at, message }: Omit<ProposalRow, "item">) => ({
  id, at, ...(plan && { plan }), ...(times && { times: JSON.parse(times) as NonNullable<Proposal["times"]> }), ...(note && { note }), ...(option && { option }), ...(message && { message }), by,
});
/** What is proposed for something in the dumpster or deleted waits for it to come back. */
const proposalLives = "EXISTS (SELECT 1 FROM list_items WHERE id=proposals.item AND trashed=0)";
/** What waits for someone to accept it, oldest first, or the last that people turned down. */
export function proposalsOf(store: Store, dismissed = false): Proposal[] {
  return store.sql<ProposalRow>(`SELECT * FROM proposals WHERE dismissed=? AND ${proposalLives} ORDER BY at ${dismissed ? "DESC LIMIT 20" : ", rowid"}`, dismissed ? 1 : 0)
    .map(row => ({ ...proposalOf(row), item: row.item }));
}
function proposalRow(store: Store, proposal: string, dismissed = false) {
  const row = store.sql<ProposalRow>("SELECT * FROM proposals WHERE id=?", proposal)[0];
  requireThat(row && (dismissed || !row.dismissed), "Someone already accepted that proposal, turned it down or changed it.", 404);
  const item = itemRow(store, row.item);
  requireThat(dismissed || !item.trashed, `Someone deleted ${item.name}.`, 404);
  return { ...row, item };
}
function propose(store: Store, actor: Member, next: Extract<Op, { op: "propose" }>): Result {
  const { sql } = store, { op: _, item: wanted, add, plan: planned, proposal, remove, note, option, message, zone, endZone, ...patch } = next;
  requireThat(!message || store.live(message), "That message is gone.", 404);
  requireThat([wanted, add, planned, proposal].filter(Boolean).length === 1, "Supply one of item, add, plan or proposal.");
  const known = proposal ? proposalRow(store, proposal) : undefined;
  const from = planned ?? known?.plan ? planRow(store, (planned ?? known?.plan)!) : undefined;
  requireThat(!remove || from, "Only something on the itinerary can be proposed to come off it.");
  const dated = Object.values({ ...patch, zone, endZone }).some(value => value !== undefined);
  requireThat(!remove || !dated, "Propose either another time or taking it off.");
  const target = add?.list ? listRow(store, add.list) : noList;
  let item = known?.item ?? from?.item ?? (wanted ? itemRow(store, wanted) : findDraft(store, target.id, add!));
  requireThat(!item?.trashed, `Someone deleted ${item?.name}. Restore it before proposing it.`, 404);
  const type = item ? typeOf(store, item) : add?.type ?? target.type;
  const before = known?.times ? JSON.parse(known.times) as NonNullable<Proposal["times"]> : undefined;
  let times: Proposal["times"];
  if (!remove && (dated || before || !from)) {
    requireThat(patch.date || before || from, "Say which date it would be on.");
    const { date: _, end: __, time: ___, endTime: ____, ...beforeNotes } = before ?? { date: "" };
    // Clearing what the plan has is a change of its own, so it stays, as nothing at all.
    const notes = Object.entries({ ...beforeNotes, ...Object.fromEntries(Object.entries({ zone, endZone }).filter(([, value]) => value !== undefined)) })
      .map(([name, value]) => [name, value ?? ""] as const).filter(([name, value]) => value || from?.plan[name as keyof Plan]);
    const moved = movePlan(before ?? from?.plan, patch, type);
    checkTimes(moved, type);
    times = { ...moved, ...Object.fromEntries(notes) };
    requireThat(!from || !isDone(from.plan, proposedPlan(from.plan, times, type)), "It is already planned for then.");
    const there = !from && item && samePlan(store, item, moved);
    // One without a time can only be one of the visits that day. This may be another already, or another proposal may have taken it.
    const isOther = there && !there.time && moved.time && (before && isSameVisit(before, there) || sql<ProposalRow>("SELECT * FROM proposals WHERE plan=? AND dismissed=0 AND times IS NOT NULL", there.id)
      .some(({ times }) => !isSameVisit(JSON.parse(times!) as PlanTimes, moved)));
    requireThat(!there || isOther, `${item?.name} is already on the itinerary that day. Pass its plan ${there ? there.id : ""} to propose a change to it.`);
  }
  requireThat(remove || times || known, "Say when it would be, or pass remove.");
  const row = {
    plan: from?.plan.id ?? null, times: times ? JSON.stringify(times) : null,
    note: note === undefined ? known?.note ?? null : note, option: option === undefined ? known?.option ?? null : option,
  };
  // Proposing the same thing again replaces what this person said before.
  const again = known ?? sql<ProposalRow>("SELECT * FROM proposals WHERE author=? AND item=? AND plan IS ? AND option IS ? AND dismissed=0", actor.id, item?.id ?? "", row.plan, row.option)
    .find(other => from || isSameVisit(JSON.parse(other.times!) as PlanTimes, times!));
  // An agent can work on several requests at once, so only a single one says by itself where this came from.
  const open = message || again?.message ? [] : sql<{ reply: number }>("SELECT reply FROM agent_progress WHERE agent=? AND startedAt IS NOT NULL LIMIT 2", actor.id);
  const source = message ?? again?.message ?? (open.length === 1 ? open[0].reply : null);
  if (!again) requireThat(sql<{ total: number }>(`SELECT count(*) AS total FROM proposals WHERE dismissed=0 AND ${proposalLives}`)[0].total < maxProposals, `${maxProposals} proposals already wait for an answer.`);
  // What is there already stays exactly as it is, since nobody has accepted anything yet.
  if (!item) {
    const { list: _, name, key, source, type, ...rest } = add!;
    // It only becomes one of the group's own once someone accepts it.
    item = save(store, actor, target, { name, key, source, type, suggested: true, fields: rest }, true);
  }
  // Someone may be saying yes to the old one right now, so another time or a removal gets an ID of its own.
  const saved = again?.times === row.times ? again.id : id();
  if (again) sql("DELETE FROM proposals WHERE id=?", again.id);
  insertProposal(store, { ...row, message: source, id: saved, item: item!.id, author: actor.id, at: store.now() });
  if (!again || again.times !== row.times) record(store, actor, {
    action: "propose", name: item!.name, item: item!.id, ...(from && { before: formatPlan(from.plan) }), ...(times && { after: formatPlan(times) }),
  });
  store.bump();
  return { item: item!.id, proposal: saved };
}
/** Makes proposals part of the itinerary, and drops other changes to the same plans. Everything else keeps waiting for its own answer. */
function accept(store: Store, actor: Member, wanted: string[], override?: boolean): Result {
  const { sql } = store, rows = [...new Set(wanted)].map(proposal => proposalRow(store, proposal));
  guard(rows.flatMap(row => row.plan ? [planRow(store, row.plan)] : []), override);
  const plans: string[] = [];
  for (const { item, ...row } of rows) {
    const { times, by } = proposalOf(row), type = typeOf(store, item);
    // Another one accepted with it can have settled or changed it.
    if (!sql("SELECT 1 FROM proposals WHERE id=?", row.id).length) continue;
    sql("DELETE FROM proposals WHERE id=? OR plan=?", row.id, row.plan);
    if (row.plan) {
      const { plan } = planRow(store, row.plan);
      if (times) plans.push(savePlan(store, actor, item, plan, { ...proposedPlan(plan, times, type), id: plan.id, by: plan.by, at: plan.at, ...(plan.confirmed && { confirmed: true }) }).plan!);
      else {
        store.archive.save("delete", planSubject(item, plan, actor), { plan: sql<PlanRow>("SELECT * FROM plans WHERE id=?", plan.id)[0] } satisfies PlanArchive);
        dropPlan(store, actor, item, plan);
      }
      continue;
    }
    // As it is now, since another one accepted with it can have kept it already.
    keep(store, actor, itemRow(store, item.id));
    const plan: Plan = { ...proposedPlan(undefined, times!, type), id: id(), by, at: store.now() };
    checkNewPlan(store, plan, type);
    writePlan(store, item.id, plan);
    adoptProposals(store, plan.id);
    record(store, actor, { action: "schedule", name: item.name, item: item.id, after: formatPlan(plan) });
    plans.push(plan.id);
  }
  store.bump();
  return { plans };
}

/** Null clears a field or a detail. Everything the patch leaves out stays. */
function mergeFields(current: Record<string, unknown>, patch: Record<string, unknown>, type: ItemType) {
  const { details, ...rest } = patch;
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
    const merged = { ...into };
    for (const [name, value] of Object.entries(from)) {
      if (value === null) delete merged[name];
      else if (value !== undefined) merged[name] = value;
    }
    return merged;
  };
  const merged = merge(current, rest);
  if (details) {
    const { label, details: known } = itemType(type);
    for (const [name, value] of Object.entries(details)) {
      // Clearing one left over from another type is fine.
      if (value === null) continue;
      const allowed = Object.keys(known).join(", ");
      requireThat(name in known, `${label} has no "${name}". ${allowed ? `Use ${allowed}, or put it in extras.` : "Put it in extras."}`);
    }
    merged.details = merge((current.details ?? {}) as Record<string, unknown>, details as Record<string, unknown>);
    if (!Object.keys(merged.details as object).length) delete merged.details;
  }
  return merged;
}

// The same key in a list is the same item. `merge` lets an agent fill in details on a repeat add.
// A person's first vote from a page only creates the item, so it can't undo edits made since.
// Either way an item without a page takes the one it is next seen on.
function save(store: Store, actor: Pick<Member, "id"> & { kind?: Member["kind"] }, list: ListRow, draft: Draft, merge: boolean, override?: boolean): ItemRow {
  const { sql } = store;
  const key = itemKey({ key: draft.key, href: draft.fields.href as string | undefined, name: draft.name });
  const known = draft.source && sql("SELECT 1 FROM artifacts WHERE id=? LIMIT 1", draft.source).length;
  if (merge) requireThat(!draft.source || known, "Source page not found.", 404);
  const source = known ? draft.source! : null;
  const existing = findDraft(store, list.id, { key: draft.key, href: draft.fields.href, name: draft.name });
  const type = draft.type ?? existing?.type ?? list.type;
  const { details } = draft.fields;
  // A page's markup can describe another type. What doesn't fit is dropped, like any other bad attribute.
  const given = merge || !details ? draft.fields
    : { ...draft.fields, details: Object.fromEntries(Object.entries(details).filter(([name]) => name in itemType(type).details)) };
  const beforeFields = existing ? JSON.parse(existing.fields) as Record<string, unknown> : {};
  const afterFields = existing && !merge ? beforeFields : mergeFields(beforeFields, given, type);
  // A name alone is enough to look up a place. Something to do isn't one.
  if (!existing && type !== "task") afterFields.checked = 0;
  const fields = JSON.stringify(afterFields);
  if (existing) {
    return saveItem(store, actor, existing, {
      source: (merge && source) || existing.source || source,
      ...(merge && { name: stayName(draft.name, given.href as string | undefined), fields, type: draft.type ?? existing.type }),
    }, override);
  }
  requireThat(sql<{ total: number }>(`SELECT count(*) AS total FROM list_items WHERE ${notDeleted}`)[0].total < maxItems, `This workspace already has ${maxItems} list items.`);
  const row: ItemRow = {
    id: id(), n: store.bump(), list: list.id, key, name: stayName(draft.name, draft.fields.href as string | undefined), fields,
    state: "idea", done: 0, source, author: actor.id, at: store.now(), type: draft.type ?? null, manual_fields: null, suggested: draft.suggested ? 1 : 0, trashed: 0,
  };
  insertItemRow(store, row);
  // Whoever accepts it adds it.
  if (!row.suggested) recordItem(store, actor, row, { action: "add" });
  return row;
}

const priceFields = ["price", "pricePerPerson", "currency", "priceFor"];
/** What describes one listing and is wrong for any other. */
const listingFields = [
  ...priceFields, "photo", "photos", "compactDescription", "summary", "place", "lat", "lng", "rating", "reviews", "priceLevel", "open", "quotes", "origin", "checked", "was",
] as const;
/** How a listing is kept up to date. Nobody chose these, so nobody restores them. */
const lookupFields = new Set(["origin", "checked", "was"]);

function staySuffix(href?: string) {
  const stay = airbnbQuote(href)?.stay;
  if (!stay) return "";
  return ` · ${formatDates({ start: stay.from, end: stay.to })}, ${stay.to.slice(0, 4)} · ${stay.guests} guest${stay.guests === 1 ? "" : "s"}`;
}
function stayName(name: string, href?: string) {
  const suffix = staySuffix(href);
  return name.endsWith(suffix) ? name : name.slice(0, 120 - suffix.length) + suffix;
}

/** Saves an edit with a record of what it replaced. A new source alone is not worth one. */
function saveItem(
  store: Store, actor: Pick<Member, "id"> & { kind?: Member["kind"] }, item: ItemRow,
  update: Partial<Pick<ItemRow, "name" | "fields" | "type" | "source">>, override?: boolean, restored?: string[],
): ItemRow {
  const next = { ...item, ...update };
  const before: ItemFields = JSON.parse(item.fields), after: ItemFields & Record<string, unknown> = JSON.parse(next.fields);
  // When a Maps short link was expanded, changing either address replaces the same source.
  const oldHref = before.href;
  const oldMap = oldHref && URL.canParse(oldHref) && isMapUrl(new URL(oldHref));
  if (oldMap && oldHref === after.href && before.mapsUrl !== after.mapsUrl) {
    if (after.mapsUrl) after.href = after.mapsUrl;
    else delete after.href;
  }
  if (oldMap && oldHref !== after.href && before.mapsUrl === after.mapsUrl && after.href && isMapUrl(new URL(after.href))) after.mapsUrl = after.href;
  const href = after.href;
  const quote = airbnbQuote(href);
  const changedListing = oldHref !== href && !(quote && same(quote, airbnbQuote(oldHref)));
  if (changedListing && next.name === item.name) {
    const old = staySuffix(oldHref);
    next.name = stayName(old && next.name.endsWith(old) ? next.name.slice(0, -old.length) : next.name, href);
  }
  const oldKey = oldHref ?? before.mapsUrl;
  if ((changedListing || before.mapsUrl !== after.mapsUrl) &&
    (ownKey(item) === itemKey({ name: item.name, href: oldKey }) || ownKey(item) === oldKey?.toLowerCase().slice(0, 400))) {
    next.key = itemKey({ name: next.name, href: href ?? after.mapsUrl });
    const conflict = find(store, item.list, next.key);
    if (isDeleted(item)) next.key = awayPrefix(item) + next.key;
    else requireThat(!conflict || conflict.id === item.id, "That listing is already in this list.", 409);
  }
  const { changed, summary } = diffEdit(item.name, next.name, item.type, next.type, before, after);
  if (!changed.length && next.source === item.source) return item;
  const refKeys = (after.refs ?? []).map(refKey), removed = (before.refs ?? []).filter(ref => !refKeys.includes(refKey(ref)));
  // Someone asked for a restored value by name, so it is as deliberate as one typed by hand.
  next.manual_fields = restored
    ? serializeManual(new Set([...parseManual(item.manual_fields), ...restored]))
    : updateManual(actor, item, changed.filter(field => field !== "refs"), before, override);
  let dropped = removed.flatMap(({ file }) => file?.key ?? []);
  if (changedListing || (!quote && changed.includes("mapsUrl"))) {
    // The old provider must never steer the next lookup, even if the previous quote was dated.
    delete after.origin;
    delete after.checked;
    if (!changed.includes("priceFor")) delete after.priceFor;
    const manual = parseManual(next.manual_fields);
    const keeps = (field: string) => changed.includes(field) || manual.includes(field);
    const room = airbnbQuote(oldHref)?.room;
    // The same room on other dates is still that room, and a link to its own site doesn't move a place. Taking a link
    // away, as a corrected place does, puts no other listing in its stead.
    const oldSource = room ?? before.mapsUrl ?? (oldMap ? oldHref : undefined);
    const source = room ? quote?.room ?? href : after.mapsUrl ?? (oldMap ? href : undefined);
    if (oldSource && source && oldSource !== source) {
      dropped.push(...itemFiles(item.fields));
      for (const field of listingFields) if (!keeps(field)) delete after[field];
      const details = Object.entries(after.details ?? {}).filter(([field]) => keeps(`details.${field}`));
      if (details.length) after.details = Object.fromEntries(details);
      else delete after.details;
      const kept = itemFiles(JSON.stringify(after));
      dropped = dropped.filter(file => !kept.includes(file));
    }
    if (changedListing && !changed.includes("mapsUrl") && !manual.includes("mapsUrl")) delete after.mapsUrl;
    if (before.priceFor && !priceFields.some(key => changed.includes(key) || manual.includes(key)))
      for (const key of priceFields) delete after[key];
    next.fields = JSON.stringify(after);
  }
  // Whoever sets a price has seen it, so nothing changed behind their back.
  if (after.was && changed.some(key => priceFields.includes(key))) {
    delete after.was;
    next.fields = JSON.stringify(after);
  }
  if (next.type !== item.type) retype(store, actor, [item], typeOf(store, next), override);
  store.sql(
    "UPDATE list_items SET key=?,name=?,fields=?,source=?,type=?,manual_fields=? WHERE id=?",
    next.key, next.name, next.fields, next.source, next.type, next.manual_fields, item.id,
  );
  if (changed.includes("refs")) {
    const had = (before.refs ?? []).map(refKey), added = (after.refs ?? []).filter(ref => !had.includes(refKey(ref)));
    const said = (refs: ItemRef[]) => refs.map(ref => refName(store, ref)).join(", ").slice(0, 200), about = { name: next.name, item: item.id };
    if (added.length) record(store, actor, { ...about, action: "attach", after: said(added) });
    if (removed.length) record(store, actor, { ...about, action: "detach", before: said(removed) });
  }
  if (changed.length) {
    if (changed.some(field => field !== "refs")) recordItem(store, actor, next, { action: "edit", before: item.name, ...(summary && { after: summary }) });
    // What left with the old listing can only come back from here. Looking it up again finds the rest.
    const replaced = diffEdit(item.name, next.name, item.type, next.type, before, JSON.parse(next.fields)).changed.filter(field => !lookupFields.has(field));
    store.archive.edit({ ...itemSubject(next, actor), keys: dropped }, Object.fromEntries(
      replaced.map(field => [field, [itemField(item, field), itemField(next, field)]]),
    ), !!restored);
  }
  store.bump();
  return next;
}
/** What the log calls something attached. */
function refName(store: Store, { label, file, message, page, href }: ItemRef) {
  if (label || file) return label ?? file!.name;
  if (page) return store.sql<{ title: string }>("SELECT title FROM artifacts WHERE id=? ORDER BY version DESC LIMIT 1", page)[0]?.title ?? "a page";
  const said = message ? store.live(message) : undefined;
  return said?.origin === "email" ? emailParts(said.text).subject : said ? `“${messageSnippet(said, 40)}”` : href ?? "a message";
}
function saveList(
  store: Store, actor: Member, list: ListRow, next: Pick<ListRow, "name" | "kind" | "track_done" | "type" | "layout">,
  override?: boolean, restored = false,
): Result {
  const { sql } = store;
  const patch = changes(listValues(list), listValues(next), ["name", "kind", "trackDone", "type", "layout"]);
  if (!Object.keys(patch).length) return { list: list.id };
  if (next.type !== list.type)
    retype(store, actor, sql<ItemRow>("SELECT * FROM list_items WHERE list=? AND type IS NULL ORDER BY n", list.id), next.type, override);
  sql("UPDATE lists SET name=?,kind=?,track_done=?,type=?,layout=? WHERE id=?", next.name, next.kind, next.track_done, next.type, next.layout, list.id);
  if (next.kind === "several") sql("UPDATE list_items SET state='idea' WHERE list=? AND state='backup'", list.id);
  // A list that picks one keeps its earliest winner.
  else sql(
    `UPDATE list_items SET state='idea' WHERE list=? AND state='pick'
     AND n>(SELECT min(n) FROM list_items WHERE list=? AND state='pick')`, list.id, list.id,
  );
  recordList(store, actor, { action: "edit-list", name: next.name, list: next.name, before: list.name });
  store.archive.edit({ kind: "list", entity: list.id, title: next.name, by: actor.id }, patch, restored);
  store.bump();
  return { list: list.id };
}

const listValues = ({ name, kind, track_done, type, layout }: Pick<ListRow, "name" | "kind" | "track_done" | "type" | "layout">) =>
  ({ name, kind, trackDone: Boolean(track_done), type, layout: layout ?? "cards" });
function itemField(item: ItemRow, field: string): unknown {
  if (field === "name" || field === "type") return item[field];
  const fields = JSON.parse(item.fields);
  return field.startsWith("details.") ? fields.details?.[field.slice(8)] : fields[field];
}
const itemSubject = (item: ItemRow, actor: Pick<Member, "id">) =>
  ({ kind: "item" as const, entity: item.id, parent: item.list, title: item.name, by: actor.id });
const planSubject = (item: ItemRow, plan: Plan, actor: Pick<Member, "id">) =>
  ({ kind: "plan" as const, entity: plan.id, parent: item.list, title: `${item.name} · ${formatPlan(plan)}`, by: actor.id });
function archivePlanEdit(store: Store, actor: Pick<Member, "id">, item: ItemRow, before: Plan, after: Plan, restored = false) {
  store.archive.edit(planSubject(item, after, actor), changes(before, after, ["date", "end", "time", "endTime", "confirmed", "ref", "info", "zone", "endZone"]), restored);
}
function snapshot(store: Store, item: ItemRow): ItemArchive {
  return {
    item,
    plans: store.sql<PlanRow>("SELECT * FROM plans WHERE item=? ORDER BY rowid", item.id),
    proposals: store.sql<{ id: string }>("SELECT id FROM proposals WHERE item=?", item.id).map(({ id }) => id),
  };
}

/** Puts back an item, list or plan, or what an edit to one replaced. Refuses with a 409 when something live is in the way. */
export function restoreTrip(store: Store, actor: Member, entry: ArchiveEntry, fields?: string[]): Result {
  if (entry.op === "edit") return revertTrip(store, actor, entry, fields);
  const { sql } = store;
  store.archive.remove(entry.id);
  if (entry.kind === "list") {
    const { list, items, plans = [] } = entry.payload as ListArchive;
    requireThat(!sql("SELECT 1 FROM lists WHERE id=?", list.id).length, `The list "${list.name}" (${list.id}) is already back.`, 409);
    const position = list.position ?? sql<{ next: number }>("SELECT coalesce(max(position) + 1, 0) AS next FROM lists")[0].next;
    sql(
      "INSERT INTO lists(id,name,kind,position,track_done,type,layout) VALUES(?,?,?,?,?,?,?)",
      list.id, list.name, list.kind, position, list.track_done, list.type, list.layout ?? "cards",
    );
    for (const { id, state, suggested, trashed } of items) {
      const item = itemRow(store, id);
      // Someone can have moved it to another list or taken it out of the dumpster since.
      if (item.list !== noList.id) continue;
      place(store, item, list, item.trashed
        ? { state: fitState(store, list, state), suggested: suggested ?? 0, trashed: trashed ?? 0 }
        : { state: fitState(store, list, item.state) });
      // Whatever it was scheduled for since at the same time replaces the old plan.
      for (const plan of plans) if (plan.item === id && !samePlan(store, item, JSON.parse(plan.times))) insertPlanRow(store, plan);
    }
    recordList(store, actor, { action: "restore-list", name: list.name, list: list.name });
    store.bump();
    return { list: list.id };
  }
  if (entry.kind === "plan") {
    const { plan } = entry.payload as PlanArchive;
    requireThat(!sql("SELECT 1 FROM plans WHERE id=?", plan.id).length, `"${entry.title}" (${plan.id}) is already on the itinerary.`, 409);
    const item = liveItem(store, plan.item);
    // Its item can have become something that needs other dates since.
    const saved = JSON.parse(plan.times) as Plan, times: PlanTimes = movePlan(undefined, saved, typeOf(store, item));
    const taken = samePlan(store, item, times);
    requireThat(!taken, `"${item.name}" is already scheduled then (plan ${taken?.id}).`, 409);
    insertPlanRow(store, { ...plan, times: JSON.stringify({ ...times, ...planNotes(saved) }) });
    record(store, actor, { action: "schedule", name: item.name, item: item.id, after: formatPlan(times) });
    store.bump();
    return { item: item.id, plan: plan.id };
  }
  const { item, plans, proposals = [], adopted = [], into } = entry.payload as ItemArchive;
  const kept = itemRow(store, item.id);
  requireThat(isDeleted(kept), `"${item.name}" (${item.id}) is already back.`, 409);
  const target = item.list === noList.id ? noList : liveList(store, item.list);
  // Off the lists, two things can share a name.
  const conflict = target.id ? find(store, target.id, ownKey(kept)) : undefined;
  requireThat(!conflict, `"${target.name}" already has "${conflict?.name}" (${conflict?.id}).`, 409);
  const restored = place(store, kept, target, {
    type: item.type ?? null, state: fitState(store, target, item.state), suggested: item.suggested ?? 0, trashed: item.trashed ?? 0,
  });
  for (const plan of plans) {
    if (!into) {
      insertPlanRow(store, plan);
      continue;
    }
    // The surviving item took the plans over. Those still scheduled go back, with any changes made since.
    const holder = sql<{ item: string }>("SELECT item FROM plans WHERE id=?", plan.id)[0]?.item;
    requireThat(!holder || holder === into, `Its dates have moved on to item ${holder}. Restore what was merged after it first.`, 409);
    sql("UPDATE plans SET item=? WHERE id=?", item.id, plan.id);
    sql("UPDATE proposals SET item=? WHERE plan=?", item.id, plan.id);
  }
  for (const { row, now } of adopted) {
    // A new reason or a dismissal since stays, and one accepted or given other times since has another ID or none.
    if (now) sql("UPDATE proposals SET id=?,item=?,plan=?,times=? WHERE id=?", row.id, row.item, row.plan, row.times, now);
    else insertProposal(store, row);
  }
  if (into) for (const proposal of proposals) sql("UPDATE proposals SET item=? WHERE id=? AND item=?", item.id, proposal, into);
  // Its list can hold another type by now.
  retype(store, actor, [restored], typeOf(store, restored), true);
  recordList(store, actor, { action: "restore", name: item.name, item: item.id, ...(target.id && { list: target.name }) });
  store.bump();
  return { item: item.id };
}
/** Being asked to restore something is the deliberate yes that changing a confirmed plan needs. */
function revertTrip(store: Store, actor: Member, entry: ArchiveEntry, fields?: string[]): Result {
  const { archive } = store;
  if (entry.kind === "list") {
    const list = liveList(store, entry.entity);
    const live = listValues(list);
    const { trackDone, ...before } = { ...live, ...archive.before(entry, name => live[name as keyof typeof live], fields) };
    return saveList(store, actor, list, { ...before, track_done: Number(trackDone) }, true, true);
  }
  if (entry.kind === "plan") {
    const row = store.sql<PlanRow>("SELECT * FROM plans WHERE id=?", entry.entity)[0];
    requireThat(row, `"${entry.title}" (${entry.entity}) is no longer on the itinerary. Restore or schedule it first.`, 409);
    const item = itemRow(store, row.item), plan = planOf(row);
    const before = archive.before(entry, name => plan[name as keyof Plan], fields);
    const reverted = { ...plan, ...before } as Plan, { id, by, at, confirmed, ...times } = reverted;
    const type = typeOf(store, item), next = movePlan(undefined, times, type);
    checkTimes(next, type);
    const lost = (["date", "end", "time", "endTime"] as const).filter(name => !(name in before) && next[name] !== plan[name]);
    requireThat(!lost.length, `"${entry.title}" (${id}) has a newer ${lost.join(" and ")} that this would drop. Use edit-plan instead.`, 409);
    return savePlan(store, actor, item, plan, { ...next, id, by, at, ...(confirmed && { confirmed }), ...planNotes(reverted) }, true);
  }
  const item = liveItem(store, entry.entity);
  const before = archive.before(entry, name => itemField(item, name), fields);
  const { name = item.name, type = item.type, ...rest } = before as Partial<Pick<ItemRow, "name" | "type">>;
  const patch: Record<string, unknown> = {}, details: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(rest)) {
    if (field.startsWith("details.")) details[field.slice(8)] = value;
    else patch[field] = value;
  }
  const merged = mergeFields(JSON.parse(item.fields), { ...patch, details }, typeOf(store, { ...item, type }));
  saveItem(store, actor, item, { name, type, fields: JSON.stringify(merged) }, true, Object.keys(before));
  return { item: item.id };
}
function liveItem(store: Store, item: string) {
  const row = store.sql<ItemRow>("SELECT * FROM list_items WHERE id=?", item)[0];
  requireThat(row && !isDeleted(row), `Its item (${item}) was deleted. Restore that first.`, 409);
  return row;
}
function liveList(store: Store, list: string) {
  const row = store.sql<ListRow>("SELECT id,name,kind,track_done,type,layout FROM lists WHERE id=?", list)[0];
  requireThat(row, `Its list (${list}) no longer exists. Restore that first.`, 409);
  return row;
}
function insertItemRow(store: Store, row: ItemRow) {
  store.sql(
    "INSERT INTO list_items(id,n,list,key,name,fields,state,done,source,author,at,type,manual_fields,suggested,trashed) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    row.id, row.n, row.list, row.key, row.name, row.fields, row.state, row.done, row.source, row.author, row.at, row.type, row.manual_fields, row.suggested ?? 0, row.trashed ?? 0,
  );
}
function insertPlanRow(store: Store, row: PlanRow) {
  store.sql(
    "INSERT OR IGNORE INTO plans(id,item,times,confirmed,ref,author,at) VALUES(?,?,?,?,?,?,?)",
    row.id, row.item, row.times, row.confirmed, row.ref, row.author, row.at,
  );
  adoptProposals(store, row.id);
}
function fitState(store: Store, target: ListRow, current: ItemState): ItemState {
  if (target.kind === "several" && current === "backup") return "idea";
  if (
    target.kind === "one" &&
    current !== "idea" &&
    store.sql("SELECT 1 FROM list_items WHERE list=? AND state=? LIMIT 1", target.id, current).length
  ) return "idea";
  return current;
}
function parseManual(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}
function serializeManual(fields: Set<string>): string | null {
  return fields.size ? JSON.stringify([...fields].sort()) : null;
}
const fieldLabels: Record<string, string> = {
  href: "link", photo: "photo", rating: "rating", reviews: "reviews",
  price: "price", pricePerPerson: "price/person", currency: "currency",
  place: "place", mapsUrl: "map link", lat: "coordinates", lng: "coordinates",
  extras: "extras", note: "note", compactDescription: "compact description", type: "type", name: "name", summary: "description", priceLevel: "price level", photos: "photos", open: "hours",
};
function showMoney(value: unknown, currency: unknown) {
  return typeof value === "number" ? formatPrice(value, typeof currency === "string" ? currency : undefined) : "none";
}
function diffEdit(
  beforeName: string, afterName: string,
  beforeType: ItemType | null, afterType: ItemType | null,
  before: Record<string, unknown>, after: Record<string, unknown>,
) {
  const changed: string[] = [];
  const parts: string[] = [];
  if (beforeName !== afterName) changed.push("name");
  if (beforeType !== afterType) {
    changed.push("type");
    parts.push(`type ${afterType ?? "default"}`);
  }
  const topKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  topKeys.delete("details");
  for (const field of topKeys) {
    if (!same(before[field], after[field])) changed.push(field);
  }
  const beforeDetails = (before.details ?? {}) as Record<string, unknown>;
  const afterDetails = (after.details ?? {}) as Record<string, unknown>;
  for (const field of new Set([...Object.keys(beforeDetails), ...Object.keys(afterDetails)])) {
    if (!same(beforeDetails[field], afterDetails[field])) {
      changed.push(`details.${field}`);
      const label = (detailSpecs[field as keyof typeof detailSpecs]?.label ?? field).toLowerCase();
      parts.push(afterDetails[field] === undefined ? `cleared ${label}` : `${label} ${String(afterDetails[field])}`);
    }
  }
  const hasPrice = changed.includes("price");
  const hasPerPerson = changed.includes("pricePerPerson");
  if (hasPrice) parts.push(`price ${showMoney(before.price, before.currency)} → ${showMoney(after.price, after.currency)}`);
  if (hasPerPerson) parts.push(`price/person ${showMoney(before.pricePerPerson, before.currency)} → ${showMoney(after.pricePerPerson, after.currency)}`);
  for (const field of changed) {
    if (field === "refs") continue;
    if (field === "name" || field === "type" || field === "price" || field === "pricePerPerson" || field.startsWith("details.")) continue;
    if (field === "currency" && (hasPrice || hasPerPerson)) continue;
    if (field === "lng" && changed.includes("lat")) continue;
    const label = fieldLabels[field] ?? field;
    if (field === "place" && typeof after.place === "string") parts.push(`place ${after.place}`);
    else if (field === "rating" && typeof after.rating === "number") parts.push(`rating ${after.rating}`);
    else parts.push(after[field] === undefined ? `cleared ${label}` : label);
  }
  return { changed, summary: parts.length ? parts.join(", ") : undefined };
}
function updateManual(
  actor: Pick<Member, "id"> & { kind?: Member["kind"] },
  item: ItemRow,
  changed: string[],
  beforeFields: Record<string, unknown>,
  override?: boolean,
): string | null {
  const manual = new Set(parseManual(item.manual_fields));
  if (!changed.length) return serializeManual(manual);
  if (actor.kind === "human") {
    for (const key of changed) manual.add(key);
    return serializeManual(manual);
  }
  if (actor.kind === "agent") {
    const blocked = changed.filter(key => manual.has(key));
    if (blocked.length) {
      if (!override) {
        const describe = (key: string) => {
          if (key === "price") return `price (${showMoney(beforeFields.price, beforeFields.currency)})`;
          if (key === "pricePerPerson") return `price/person (${showMoney(beforeFields.pricePerPerson, beforeFields.currency)})`;
          if (key === "name") return `name (${item.name})`;
          if (key.startsWith("details.")) return key.slice(8);
          return fieldLabels[key] ?? key;
        };
        const names = [...new Set(blocked.map(describe))].join(", ");
        throw new Problem(
          `"${item.name}" has manually edited ${names}. Ask before overwriting, or pass override: true if someone explicitly asked to change it.`,
          409,
        );
      }
      for (const key of blocked) manual.delete(key);
    }
  }
  return serializeManual(manual);
}
function fillMissing(into: Record<string, unknown>, from: Record<string, unknown>, intoType: ItemType) {
  const fields: Record<string, unknown> = { ...into };
  const added: string[] = [];
  for (const [field, value] of Object.entries(from)) {
    if (field === "details" || value === undefined) continue;
    if (field === "refs" && fields.refs) {
      fields.refs = [...new Map([...fields.refs as ItemRef[], ...value as ItemRef[]].map(ref => [refKey(ref), ref])).values()];
      continue;
    }
    if (fields[field] === undefined) {
      fields[field] = value;
      added.push(field);
    }
  }
  const fromDetails = from.details as Record<string, unknown> | undefined;
  if (fromDetails) {
    const known = itemType(intoType).details;
    const mergedDetails = { ...((fields.details ?? {}) as Record<string, unknown>) };
    for (const [field, value] of Object.entries(fromDetails)) {
      if (field in known && mergedDetails[field] === undefined && value !== undefined) {
        mergedDetails[field] = value;
        added.push(`details.${field}`);
      }
    }
    if (Object.keys(mergedDetails).length) fields.details = mergedDetails;
  }
  return { fields, added };
}

function allowState(list: ListRow, state: ItemState) {
  requireThat(state !== "backup" || list.kind === "one", "Only a list that picks one item can have a backup.");
}

function setState(store: Store, actor: Pick<Member, "id">, item: ItemRow, state: ItemState) {
  const { sql } = store;
  const list = listRow(store, item.list);
  const { kind } = list;
  allowState(list, state);
  if (state !== "idea") keep(store, actor, item);
  if (state === item.state) return;
  // One winner and one backup at a time. Whatever it replaces goes back to being an idea.
  if (kind === "one" && state !== "idea") {
    sql("UPDATE list_items SET state='idea' WHERE list=? AND id<>? AND state=?", item.list, item.id, state);
  }
  sql("UPDATE list_items SET state=? WHERE id=?", state, item.id);
  recordItem(store, actor, item, { action: state === "idea" ? "unpick" : state });
  store.bump();
}


/** Something an agent only mentioned, or sitting in the dumpster, becomes active on the list again. */
function keep(store: Store, actor: Pick<Member, "id">, item: ItemRow): ItemRow {
  let next = item;
  if (next.trashed) {
    setTrashed(store, actor, next, false);
    next = { ...next, trashed: 0, suggested: 0 };
  }
  if (!next.suggested) return next;
  next = { ...next, suggested: 0, n: store.bump(), author: actor.id, at: store.now() };
  store.sql("UPDATE list_items SET suggested=0,n=?,author=?,at=? WHERE id=?", next.n, next.author, next.at, next.id);
  recordItem(store, actor, next, { action: "add" });
  return next;
}
/** The list someone would look in for a kind of thing. */
function listFor(store: Store, type: ItemType) {
  return store.sql<{ id: string }>("SELECT id FROM lists WHERE type=? ORDER BY position, rowid LIMIT 1", type)[0]?.id ?? noList.id;
}

/** The same room for the same dates and guests. Its key can be an explicit one, or from before keys said all that. */
function findStay(store: Store, href: string | undefined, list?: string) {
  const quote = airbnbQuote(href);
  if (!quote) return;
  const origin = `airbnb:${quote.room}`;
  return store.sql<ItemRow>(`SELECT * FROM list_items WHERE ${notDeleted} AND (json_extract(fields,'$.origin')=? OR json_extract(fields,'$.href') LIKE '%airbnb.%')
    ${list === undefined ? "" : "AND list=?"} ORDER BY suggested, n`, origin, ...(list === undefined ? [] : [list])).find(row => {
    const fields = JSON.parse(row.fields) as ItemFields;
    const saved = airbnbQuote(fields.href);
    return (saved ? saved.room === quote.room : fields.origin === origin) && same(saved?.stay ?? fields.priceFor, quote.stay);
  });
}
/** Finds something already saved by any of the ways to point at it. */
export function knownItem(store: Store, { href, origin, name, list }: { href?: string; origin?: string; name?: string; list?: string }) {
  // Where one place was saved twice, the list asked for wins, and then the one people kept.
  const first = (where: string, ...args: string[]) =>
    store.sql<{ id: string }>(`SELECT id FROM list_items WHERE ${notDeleted} AND (${where}) ORDER BY list=? DESC, suggested, n LIMIT 1`, ...args, list ?? "")[0]?.id;
  if (airbnbQuote(href)) return (list && findStay(store, href, list) || findStay(store, href))?.id;
  if (origin) {
    const same = first("json_extract(fields,'$.origin')=?", origin);
    if (same) return same;
  }
  if (href) return first("json_extract(fields,'$.href')=? OR json_extract(fields,'$.mapsUrl')=? OR key=?", href, href, itemKey({ href, name: "" }));
  if (name) return first(`lower(name)=lower(?)${list ? " AND list=?" : ""}`, name, ...(list ? [list] : []));
}
/** Saves what an agent mentioned, out of the way until someone wants it. */
export function suggest(store: Store, actor: Member, draft: { id: string; name: string; href?: string; list?: string; source?: string; found: Found | null; tried?: boolean }) {
  const { found } = draft;
  const type = found?.type;
  const target = listRow(store, draft.list ?? (type ? listFor(store, type) : noList.id));
  const mapLink = !!draft.href && draft.href === found?.fields.mapsUrl;
  const key = itemKey(draft);
  requireThat(!find(store, target.id, key), "This item was saved while the document was uploading. Try again.", 409);
  requireThat(store.sql<{ total: number }>(`SELECT count(*) AS total FROM list_items WHERE ${notDeleted}`)[0].total < maxItems, `This workspace already has ${maxItems} list items.`);
  insertItemRow(store, {
    id: draft.id, n: store.bump(), list: target.id, key, name: stayName(draft.name, draft.href), fields: JSON.stringify({ ...(draft.href && !mapLink && { href: draft.href }), ...(!draft.tried && { checked: 0 }) }),
    state: "idea", done: 0, source: draft.source ?? null, author: actor.id, at: store.now(), type: type && type !== target.type ? type : null,
    manual_fields: null, suggested: 1, trashed: 0,
  });
  if (draft.tried) return fill(store, draft.id, found);
}

/** What only a listing knows, so a newer look replaces it. The rest only fills gaps. */
const listed = new Set(["rating", "reviews", "priceLevel", "open", "quotes", "origin", "priceFor"]);
/** Adds what a listing says to an item. What a person typed always stays. */
export function fill(store: Store, id: string, found: Found | null, expected?: string) {
  const item = store.sql<ItemRow>("SELECT * FROM list_items WHERE id=?", id)[0];
  if (!item) return;
  const fields = JSON.parse(item.fields) as ItemFields & Record<string, unknown>, manual = new Set(parseManual(item.manual_fields));
  if (expected && expected !== lookupSource(item.name, fields)) return;
  const next: Record<string, unknown> = { ...fields, checked: store.now() };
  let { name, type } = item;
  if (found) {
    const { details, price, pricePerPerson, currency, priceFor, ...rest } = found.fields;
    for (const [field, value] of Object.entries(rest))
      if (value !== undefined && !manual.has(field) && (fields[field] === undefined || listed.has(field))) next[field] = value;
    // A price someone gave stands unless the listing was asked for these exact dates.
    if (price !== undefined && !priceFields.some(key => manual.has(key)) &&
      (fields.priceFor || priceFields.every(key => fields[key] === undefined))) {
      if (fields.price !== undefined && fields.price !== price && fields.currency === currency && same(fields.priceFor, priceFor))
        next.was = { price: fields.price, currency, at: store.now() };
      Object.assign(next, { price, pricePerPerson, currency, priceFor });
    }
    // Whatever was pasted is a name only until the real one is known.
    if (found.name && !manual.has("name") && /^(https?:|www\.)|^[\w-]+(\.[\w-]+)+$/i.test(name)) name = stayName(found.name, fields.href);
    const own = listRow(store, item.list).type;
    if (!type && found.type && found.type !== own && own === defaultItemType && !manual.has("type")) {
      type = found.type;
      retype(store, { id: item.author }, [item], type, true);
    }
    const known = itemType(type ?? own).details;
    const given = Object.entries(details ?? {}).filter(([key]) => key in known && !manual.has(`details.${key}`));
    const merged = { ...Object.fromEntries(given), ...fields.details };
    if (Object.keys(merged).length) next.details = merged;
  }
  store.sql("UPDATE list_items SET name=?,type=?,fields=? WHERE id=?", name, type, JSON.stringify(next), id);
  store.bump();
  return lookupSource(name, next);
}

function lookupSource(name: string, fields: ItemFields) {
  return JSON.stringify([name, fields.href, fields.mapsUrl, fields.origin, fields.priceFor]);
}
/** Swaps a listing's pictures for our own copies of them. */
export function addPhotos(store: Store, id: string, photos: string[], expected?: string) {
  const item = store.sql<ItemRow>("SELECT * FROM list_items WHERE id=?", id)[0];
  if (!item || !photos.length) return false;
  const fields = JSON.parse(item.fields) as ItemFields, manual = parseManual(item.manual_fields);
  if (expected && expected !== lookupSource(item.name, fields)) return false;
  const cover = fields.photo && (manual.includes("photo") || fields.photo.startsWith("file:")) ? fields.photo : photos[0];
  store.sql("UPDATE list_items SET fields=? WHERE id=?", JSON.stringify({ ...fields, photo: cover, photos: [...new Set([cover, ...(fields.photos ?? []), ...photos])] }), id);
  store.bump();
  return true;
}

const day = 86_400_000;
export type Due = { id: string; expected: string; name: string; href?: string; origin?: string; photo?: string; hasPhotos: boolean };
/** When to read each listing again, first the ones it never was for. Nothing about a trip that is over changes anymore. */
function lookups(store: Store): { item: ItemRow; at: number }[] {
  if (!store.setting("trip")) return [];
  const dates = tripDates(store), today = new Date(store.now()).toISOString().slice(0, 10);
  const over = !!dates && dates.end < today;
  return store.sql<ItemRow & { scheduled: number | null }>(`
    SELECT list_items.*, scheduled FROM list_items
    LEFT JOIN (SELECT item, max(at) AS scheduled FROM plans GROUP BY item) ON item=list_items.id
    WHERE ${notDeleted} ORDER BY coalesce(json_extract(fields,'$.checked'),0), n DESC
  `).flatMap(item => {
    const { checked, origin, priceFor, href, mapsUrl, lat, photo, photos } = JSON.parse(item.fields) as ItemFields;
    // A map link says exactly which place it is, so not finding it was a failure to try again.
    const lost = !origin && lat === undefined && [href, mapsUrl].some(url => url && URL.canParse(url) && isMapUrl(new URL(url)));
    // Zero is a queued lookup, including a bare name that has no link yet.
    if (!checked) return checked === 0 || origin || href || mapsUrl || lat !== undefined ? { item, at: 0 } : [];
    if (over || item.suggested) return [];
    // A booking needs its picture now, even if the last lookup missed while it was still an idea.
    if (item.scheduled && item.scheduled > checked && !photo && !photos?.length && (lost || origin)) return { item, at: 0 };
    if (lost) return { item, at: checked + day };
    if (!origin) return [];
    const stay = priceFor && priceFor.from >= today;
    return { item, at: checked + (stay ? 2 : 14) * day };
  });
}
export function nextDue(store: Store) {
  const all = lookups(store);
  return all.length ? Math.max(store.now(), Math.min(...all.map(({ at }) => at))) : null;
}
/** Items whose listing should be read now. */
export function dueItems(store: Store, limit: number): Due[] {
  const now = store.now();
  return lookups(store).filter(({ at }) => at <= now).slice(0, limit).map(({ item }) => {
    const fields = JSON.parse(item.fields) as ItemFields;
    const { origin, href, mapsUrl, photo, photos, priceFor } = fields;
    // A stay's price is only for the dates it was asked for.
    const quote = airbnbQuote(href);
    const dated = priceFor && href && !quote?.stay && `${href.split("?")[0]}?check_in=${priceFor.from}&check_out=${priceFor.to}&adults=${priceFor.guests}`;
    const chosenMap = !quote && parseManual(item.manual_fields).includes("mapsUrl") && mapsUrl;
    return { id: item.id, expected: lookupSource(item.name, fields), name: item.name, href: dated || chosenMap || href || mapsUrl, origin, photo, hasPhotos: !!photos?.length };
  });
}
/** Roughly where the trip is, to tell apart places that share a name. */
export function tripCenter(store: Store): { lat: number; lng: number } | undefined {
  const spots = store.sql<{ lat: number; lng: number }>(
    `SELECT json_extract(fields,'$.lat') AS lat, json_extract(fields,'$.lng') AS lng FROM list_items WHERE ${notDeleted} AND json_extract(fields,'$.lat') IS NOT NULL`,
  );
  const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  return spots.length ? { lat: middle(spots.map(one => one.lat)), lng: middle(spots.map(one => one.lng)) } : undefined;
}
/** The pictures and attached files items keep, which nothing else may point at. */
export function itemFiles(fields: string) {
  const saved: ItemFields = JSON.parse(fields);
  return [...itemPhotos(saved).filter(photo => photo.startsWith("file:")).map(photo => photo.slice(5)), ...(saved.refs ?? []).flatMap(({ file }) => file?.key ?? [])];
}
