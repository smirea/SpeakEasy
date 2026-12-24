import {
  closedOn, factKeys, findItem, formatDay, htmlKeys, itemKey, itemLead, markdownLink, maxText, parseDoc, replaceEntryLinks, rewriteBlocks, viewItems,
  type DocRow, type Member, type Part, type PartOf, type SourceBlock, type Trip,
} from "@repo/shared";
import type { Context } from "./actions.ts";
import { id, Problem, requireThat } from "./db.ts";
import { discard, savePage, storedHtml } from "./files.ts";
import { addPhotos, dueItems, fill, knownItem, nextDue, suggest, tripCenter, tripState, type Due, type Found } from "./lists.ts";
import { copyPhoto, lookup } from "./lookup.ts";
import type { Store } from "./store.ts";

export type Prepared = {
  stage: () => string;
  html: string[];
  commit: (source?: string) => string[];
  finish?: () => void;
  /** What to delete again when nothing was saved after all. */
  stored: string[];
};
type Find = { id: string; known?: string; name: string; href?: string; list?: string; found: Found | null; tried?: boolean };

const guide = (topic: string) => ` See speakeasy_runtime({role:"guide", topic:"${topic}"}).`;
const lookupsAtOnce = 8;
/** A page can name a whole city's worth of places. The rest are looked up later, a few at a time. */
const lookupsPerDocument = 40;

/** Runs a few at a time, so one long page doesn't open a hundred connections. */
async function each<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) await run(next);
  }));
}

/** A poll can only inherit votes from the document being edited, by its ID or else its question. The same choices can answer anything. */
function pollIds(parts: Part[], previous: string) {
  const isPoll = (part: Part): part is PartOf<"poll"> => part.kind === "poll";
  const current = parts.filter(isPoll), old = parseDoc(previous).parts.filter(isPoll).filter(poll => poll.id);
  const ids = new Map<PartOf<"poll">, string>();
  const used = new Set<string>();
  const question = (a: PartOf<"poll">, b: PartOf<"poll">) => a.question.trim().toLowerCase() === b.question.trim().toLowerCase();
  const choices = (a: PartOf<"poll">, b: PartOf<"poll">) => a.choices.filter(choice => b.choices.includes(choice)).length >= 2;
  for (const match of [
    (a: PartOf<"poll">, b: PartOf<"poll">) => a.id === b.id && (question(a, b) || choices(a, b)), question,
  ]) {
    const candidates = current.filter(poll => !ids.has(poll)).map(poll => ({
      poll, matches: old.filter(prior => !used.has(prior.id!) && match(poll, prior)),
    }));
    for (const { poll, matches } of candidates) {
      if (matches.length !== 1 || candidates.some(other => other.poll !== poll && other.matches.includes(matches[0]))) continue;
      ids.set(poll, matches[0].several && !poll.several ? id() : matches[0].id!);
      used.add(matches[0].id!);
    }
  }
  for (const poll of current) if (!ids.has(poll)) ids.set(poll, id());
  return ids;
}

function htmlArgs(block: SourceBlock, key?: string) {
  const rest = block.options.tokens.filter(token => token.key !== "key").map(token => token.text);
  return [key && `key=${key}`, ...rest].filter(Boolean).join(" ");
}

/** Stage IDs before writing page text to R2. Only commit writes to SQLite, inside the document transaction. */
export async function prepareDocument(
  ctx: Context, author: Member, text: string, kind: "card" | "artifact", previous?: () => string | Promise<string>,
): Promise<Prepared> {
  const { store, env, space } = ctx;
  const strict = author.kind === "agent";
  const limit = (value: string) => requireThat(kind === "artifact" || value.length <= maxText, `Keep a message under ${maxText.toLocaleString("en-US")} characters. Publish a page for more.`);
  if (!text.includes(":::")) {
    limit(text);
    return { stage: () => text, html: [], commit: () => [], stored: [] };
  }
  const trip = store.setting("trip") ? tripState(store, author.id) : undefined;
  const doc = parseDoc(text);
  if (strict) {
    const problems = [...doc.problems, ...checkFacts(doc.parts, trip, store)];
    requireThat(!problems.length, `Not saved. ${problems.join(" ")}${/chart|html/.test(problems[0] ?? "") ? guide(/html/.test(problems[0]) ? "html" : "chart") : ""}`);
  }
  const prior = previous && doc.parts.some(part => part.kind === "poll") ? await previous() : "";
  const polls = pollIds(doc.parts, prior);
  const stored: string[] = [];
  try {
    const bodies = new Map<PartOf<"html">, string>();
    const links = new Map<DocRow, Find>(), sought = new Map<string, Find>();
    for (const { part, body, entries } of doc.blocks) {
      if (part.kind === "html") {
        let html = body;
        if (part.key && !body.trim()) {
          const saved = await storedHtml(env.FILES, space, part.key);
          requireThat(saved, `Not saved. The HTML key=${part.key} doesn’t exist here. Write the HTML in the block instead.`);
          // Frames in messages and pages run on separate origins.
          if (!saved.kind || saved.kind === kind) {
            bodies.set(part, part.key);
            continue;
          }
          html = saved.html;
        }
        const key = await savePage(env.FILES, space, html, "html", kind);
        stored.push(`pages/${key}`);
        bodies.set(part, key);
      }
      if (!trip || part.kind !== "items") continue;
      for (const { row } of entries) {
        const { href, name } = row;
        if (href ? markdownLink(href) !== "web" : part.view === "days" || !name) continue;
        // One link can be saved in several lists. A new one is saved once, in the list that asks for it.
        const known = knownItem(store, { href, name, list: part.list });
        const ref = known ?? (href ? itemKey({ href, name }) : `${part.list ?? ""}:${name.toLowerCase()}`);
        let find = sought.get(ref);
        if (find) find.list ??= part.list;
        else {
          find = { id: known ?? id(), known, name: (name || href!).slice(0, 120), href, list: part.list, found: null };
          sought.set(ref, find);
        }
        links.set(row, find);
      }
    }

    const pending = [...sought.values()].filter(find => !find.known);
    const near = pending.length ? tripCenter(store) : undefined;
    await each(pending.slice(0, lookupsPerDocument), lookupsAtOnce, async find => {
      const found = await lookup({ name: find.name, href: find.href, near }, env.GOOGLE_MAPS_API_KEY);
      if (found === undefined) return;
      find.found = found;
      find.tried = true;
    });

    // A short map link and a name can turn out to be the same place. Recheck after an upload
    // only if someone could have saved one of these places in the meantime.
    const finds: Find[] = [];
    let revision: number | undefined, ready = "";
    function stage() {
      const current = store.seq();
      if (revision === current) return ready;
      revision = current;
      finds.length = 0;
      const places = new Map<string, string>();
      for (const find of sought.values()) {
        const origin = find.found?.fields.origin;
        const place = origin?.startsWith("google:") ? origin : undefined;
        const known = knownItem(store, { ...find, origin }) ?? (place && places.get(place));
        if (known) {
          find.id = known;
          find.known = known;
        } else {
          requireThat(!find.known, "A place changed while the document was uploading. Read it again.", 409);
          finds.push(find);
        }
        if (place) places.set(place, find.id);
      }
      ready = rewriteBlocks(doc, block => {
        const { part } = block;
        if (part.kind === "html") return { args: htmlArgs(block, bodies.get(part)), body: "" };
        if (part.kind === "poll") return { args: `${part.several ? "several" : "one"} id=${polls.get(part)}` };
        if (part.kind === "items" && links.size) return { body: replaceEntryLinks(block, row => {
          const item = links.get(row);
          return item && `?item=${item.id}`;
        }) };
      });
      limit(ready);
      // Two links can turn out to be one item, and nothing could edit the document with it there twice.
      const problems = strict && links.size ? parseDoc(ready).problems : [];
      requireThat(!problems.length, `Not saved. Two of its links lead to the same item. ${problems.join(" ")}`);
      return ready;
    }
    let queued = false;
    return {
      stage, html: [...bodies.values()], stored,
      commit(source) {
        for (const find of finds) {
          const expected = suggest(store, author, { ...find, source });
          if (expected && find.found?.photos.length) queuePhotos(store, find.id, find.found.photos, expected);
        }
        for (const [poll, id] of polls) store.addPoll(id, poll.several);
        queued = finds.some(find => !find.tried);
        if (queued) store.setSetting("lookup", String(store.now() + 30_000));
        return strict ? receipt(doc.parts, links, store.setting("trip") ? tripState(store, author.id) : undefined, new Set(finds.map(find => find.id))) : [];
      },
      finish() {
        if (photosWaiting(store)) ctx.later(copyPhotos(ctx));
        if (queued) ctx.later(fillItems(ctx, 100));
      },
    };
  } catch (error) {
    if (stored.length) await env.FILES.delete(stored).catch(console.error);
    throw error;
  }
}

function checkFacts(parts: Part[], trip: Trip | undefined, store: Store) {
  const problems: string[] = [];
  parts.forEach(part => {
    if (part.kind !== "items" && !(part.kind === "chart" && "show" in part)) return;
    if (!trip) return void problems.push("Items need trip planning, which is off in this workspace.");
    const whole = part.kind === "items" && trip.lists.find(list => list.id === part.list);
    const items = part.groups.flatMap(group => group.entries).flatMap(row => {
      const item = row.item && findItem(trip, row.item)?.item;
      if (row.item && !item) problems.push(`“${row.name}” points at ?item=${row.item}, which doesn’t exist. Read workspace_state({include:["lists"]}), or link it by its URL instead.`);
      return item || [];
    });
    if (part.kind === "items" && part.list && !store.sql("SELECT 1 FROM lists WHERE id=?", part.list).length) problems.push(`There is no list ${part.list}.`);
    const names = part.kind === "items" ? part.show ?? [] : [part.show];
    const extra = names.filter(name => !factKeys.includes(name) && ![...items, ...(whole ? whole.items : [])].some(item => item.extras?.some(([label]) => label.toLowerCase() === name.toLowerCase())));
    if (extra.length) problems.push(`No item here has “${extra.join(", ")}”. show= takes ${factKeys.join(", ")}, or the label of an extra.`);
  });
  return problems;
}

/** What an agent should know after saving, so it doesn't have to read everything back. */
function receipt(parts: Part[], links: Map<DocRow, Find>, trip: Trip | undefined, found: Set<string>) {
  const notes: string[] = [], told = new Set<string>();
  parts.forEach((part, i) => {
    if (part.kind !== "items") return;
    const groups = part.groups.map(group => ({
      ...group, entries: group.entries.map(row => links.has(row) ? { ...row, item: links.get(row)!.id } : row),
    }));
    for (const { date, rows } of viewItems({ ...part, groups }, trip)) for (const { item, name, warnings, gone } of rows) {
      if (gone) notes.push(`“${name}” was deleted.`);
      if (!item) continue;
      if (found.has(item.id) && !told.has(item.id)) {
        told.add(item.id);
        const { rating, price, facts } = itemLead(item, { rates: null });
        const known = [rating && `★ ${rating}`, price, ...facts.map(fact => fact.says)].filter(Boolean).join(", ");
        notes.push(`${item.name} (?item=${item.id}) is a suggestion until someone votes${known ? `: ${known}` : ", and nothing could be looked up"}.`);
      }
      if (part.view === "map" && item.lat === undefined) notes.push(`${item.name} has no position, so it isn’t on the map in block ${i + 1}. Set lat and lng with update_lists.`);
      const closed = date && closedOn(item, date);
      if (closed) notes.push(`${item.name}: ${closed}, but it is under ${formatDay(date)}.`);
      else for (const warning of warnings) notes.push(`${item.name}: ${warning}.`);
    }
  });
  return [...new Set(notes)].slice(0, 40);
}

const photosAtOnce = 6, photosPerSave = 24;
type Waiting = { item: string; n: number; address: string; expected: string };
/** A listing's pictures wait in the database, as a Worker can stop at any moment once its requests are answered. */
function queuePhotos(store: Store, item: string, photos: string[], expected: string) {
  store.sql("DELETE FROM photo_queue WHERE item=?", item);
  photos.forEach((address, n) => store.sql("INSERT INTO photo_queue(item,n,address,expected) VALUES(?,?,?,?)", item, n, address, expected));
}
export function photosWaiting(store: Store) {
  return store.sql("SELECT 1 FROM photo_queue LIMIT 1").length > 0;
}
/** When each workspace last started a round. A run that was cut off never says it ended, so an old one doesn't count. */
const copying = new WeakMap<Store, number>();
/** Copies the waiting pictures, covers first, and saves a few at a time. The alarm goes on with what a stopped Worker left. */
export async function copyPhotos({ store, env, space, changed, alive, schedule }: Context) {
  if (Date.now() - (copying.get(store) ?? 0) < 120_000) return;
  try {
    schedule();
    while (alive()) {
      copying.set(store, Date.now());
      const waiting = store.sql<Waiting>("SELECT * FROM photo_queue ORDER BY n,rowid LIMIT ?", photosPerSave);
      if (!waiting.length) return;
      const copies = new Map<Waiting, string>();
      await each(waiting, photosAtOnce, async row => {
        const photo = await copyPhoto(env.FILES, space, row.address, env.GOOGLE_MAPS_API_KEY);
        if (photo) copies.set(row, photo);
      });
      const unused: string[] = [];
      if (alive()) store.atomic(() => {
        for (const row of waiting) {
          const { item, n, address, expected } = row, photo = copies.get(row);
          if (photo && !addPhotos(store, item, [photo], expected)) unused.push(photo);
          // Another listing's pictures can have taken this place in the meantime.
          store.sql("DELETE FROM photo_queue WHERE item=? AND n=? AND address=? AND expected=?", item, n, address, expected);
        }
      });
      else unused.push(...copies.values());
      if (unused.length) await discard(env.FILES, space, unused.map(photo => photo.slice(5)));
      if (copies.size > unused.length) changed();
    }
  } finally {
    copying.delete(store);
  }
}

/** What each workspace is looking up right now. Another change meanwhile leaves those alone. */
const running = new WeakMap<Store, Set<string>>();
/** Looks up items people added or that are due for another look. One it couldn't ask about stays due. Returns how many got an answer. */
export async function fillItems(ctx: Context, limit = 20) {
  const { store, env, changed, alive } = ctx;
  const busy = running.get(store) ?? new Set();
  running.set(store, busy);
  const source = (item: Due) => item.id + item.expected;
  const due = dueItems(store, Infinity).filter(item => !busy.has(source(item))).slice(0, limit), near = tripCenter(store);
  if (!due.length) return 0;
  const results = new Map<string, Found | null | undefined>();
  for (const item of due) busy.add(source(item));
  try {
    await each(due, lookupsAtOnce, async item => {
      results.set(item.id, await lookup({ name: item.name, href: item.href, origin: item.origin, near }, env.GOOGLE_MAPS_API_KEY));
    });
  } finally {
    for (const item of due) busy.delete(source(item));
  }
  const done = due.filter(item => results.get(item.id) !== undefined);
  if (!alive() || !done.length) return 0;
  store.atomic(() => {
    for (const item of done) {
      const found = results.get(item.id)!;
      const expected = fill(store, item.id, found, item.expected);
      if (!expected || item.hasPhotos) continue;
      const own = item.photo && !item.photo.startsWith("file:") ? [item.photo] : [];
      const all = [...own, ...(found?.photos ?? [])];
      if (all.length) queuePhotos(store, item.id, all, expected);
    }
  });
  changed();
  // Not awaited, so whatever is still due is scheduled before a long copy can be cut off.
  ctx.later(copyPhotos(ctx));
  return done.length;
}

const day = 86_400_000;
/** When the next listings should be read again. */
export function nextLookup(store: Store) {
  if (!store.setting("trip")) return null;
  return Number(store.setting("lookup")) || nextDue(store);
}
export async function refreshItems(ctx: Context) {
  const { store, alive } = ctx;
  // Set first, so a crash or a provider that is down waits instead of starting over at once.
  store.setSetting("lookup", String(store.now() + day));
  const done = await fillItems(ctx);
  if (!alive() || !done) return;
  if (dueItems(store, 1).length) store.setSetting("lookup", String(store.now() + 30_000));
  ctx.schedule();
}

/** Replaces exact pieces of a saved document. */
export function editText(text: string, edits: { old: string; new: string }[], read: string) {
  return edits.reduce((current, { old, new: next }, i) => {
    const first = current.indexOf(old);
    if (old && first >= 0 && first === current.lastIndexOf(old)) return current.replace(old, () => next);
    throw new Problem(`Not saved. edits[${i}].old must match exactly once. Links were replaced by ?item=ID and HTML by key= when it was saved, so read it first: ${read}.`);
  }, text);
}
/** Puts the HTML back into its blocks, to read or edit a document as it was written. */
export async function withHtml({ env, space }: Context, text: string) {
  const doc = parseDoc(text);
  const bodies = new Map(await Promise.all(htmlKeys(text).map(async key => [key, (await storedHtml(env.FILES, space, key))?.html] as const)));
  return rewriteBlocks(doc, block => {
    const { part } = block;
    if (part.kind !== "html" || !part.key) return;
    const html = bodies.get(part.key);
    return html === undefined ? undefined : { args: htmlArgs(block), body: html };
  });
}
