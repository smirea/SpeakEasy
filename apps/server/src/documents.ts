import {
  closedOn, factKeys, findItem, formatDay, htmlKeys, itemLead, maxText, parseDoc, replaceEntryLinks, rewriteBlocks, viewItems, type Member, type Trip,
} from "@repo/shared";
import type { Context } from "./actions.ts";
import { id, Problem, requireThat } from "./db.ts";
import { discard, savePage, storedHtml } from "./files.ts";
import { addPhotos, dueItems, fill, knownItem, suggest, tripCenter, tripState, type Found } from "./lists.ts";
import { copyPhoto, lookup } from "./lookup.ts";
import type { Store } from "./store.ts";

/** Checked and looked up, but not saved. `commit` saves what it found and returns the text to store. */
export type Prepared = {
  commit: (source?: string) => { text: string; receipt: string[] };
  /** What to delete again when nothing was saved after all. */
  stored: string[];
};
type Find = { id: string; name: string; href?: string; list?: string; found: Found | null; tried?: boolean };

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

/**
 * Gets a message or page ready to save: checks its blocks, moves HTML to storage, gives polls an ID, and looks up the places it
 * links to. An agent's mistakes stop here with what to change. A person's text is saved whatever it says.
 */
export async function prepareDocument(ctx: Context, author: Member, text: string, kind: "card" | "artifact"): Promise<Prepared> {
  const { store, env, space } = ctx;
  const strict = author.kind === "agent", isPage = kind === "artifact";
  const plain = { commit: () => ({ text, receipt: [] }), stored: [] };
  const limit = (value: string) => requireThat(isPage || value.length <= maxText, `Keep a message under ${maxText.toLocaleString("en-US")} characters. Publish a page for more.`);
  if (!text.includes(":::")) {
    limit(text);
    return plain;
  }
  const trip = store.setting("trip") ? tripState(store, author.id) : undefined;
  const doc = parseDoc(text);
  if (strict) {
    const problems = [...doc.problems, ...checkFacts(text, trip, store)];
    requireThat(!problems.length, `Not saved. ${problems.join(" ")}${/chart|html/.test(problems[0] ?? "") ? guide(/html/.test(problems[0]) ? "html" : "chart") : ""}`);
  }

  const stored: string[] = [];
  try {
    // HTML lives beside the text, on an origin of its own.
    const bodies: string[] = [];
    let blocks = 0;
    const raw: { args: string; body: string }[] = [];
    rewriteBlocks(text, block => void (block.name === "html" && raw.push(block)));
    for (const { args, body } of raw) {
      const key = /(?:^|\s)key=([\w-]+)/.exec(args)?.[1];
      let html = body, save = true;
      if (key && !body.trim()) {
        const saved = await storedHtml(env.FILES, space, key);
        requireThat(saved, `Not saved. The HTML key=${key} doesn’t exist here. Write the HTML in the block instead.`);
        html = saved.html;
        // Frames in messages and pages run on separate origins.
        save = saved.kind !== undefined && saved.kind !== kind;
        if (!save) bodies.push(key);
      }
      if (save) {
        const next = await savePage(env.FILES, space, html, "html", kind);
        stored.push(`pages/${next}`);
        bodies.push(next);
      }
    }
    const polls: { id: string; several: boolean }[] = [];
    let ready = rewriteBlocks(text, ({ name, args }) => {
      if (name === "html") return { args: [`key=${bodies[blocks++]}`, args.replace(/(?:^|\s)key=\S+/, "").trim()].filter(Boolean).join(" "), body: "" };
      if (name !== "poll") return;
      const given = /(?:^|\s)id=([a-f0-9]{16})\b/.exec(args)?.[1];
      const known = given && store.sql("SELECT 1 FROM polls WHERE id=?", given).length;
      const poll = known ? given : id();
      polls.push({ id: poll, several: /\bseveral\b/.test(args) });
      return { args: `${/\bseveral\b/.test(args) ? "several" : "one"} id=${poll}` };
    });

    const finds: Find[] = [];
    if (trip) {
      const saved = new Map<string, string>(), sought = new Map<string, Find>();
      const visit = (use: (ref: string, href: string | undefined, name: string, list?: string) => string | undefined) =>
        rewriteBlocks(ready, ({ name, args, body }) => {
          if (name !== "items") return;
          const list = /(?:^|\s)list=([a-f0-9]{16})\b/.exec(args)?.[1];
          return { body: replaceEntryLinks(body, (href, label) => {
            // A day can hold plain steps, such as a walk back. Anywhere else a bare name is a place to look up.
            if (href ? !/^https?:\/\//i.test(href) : /\bdays\b/.test(args) || !label) return;
            return use(href ?? `name:${label.toLowerCase()}`, href, label, list);
          }) };
        });
      visit((ref, href, name, list) => {
        const item = knownItem(store, href ? { href } : { name });
        if (item) saved.set(ref, item);
        else if (!sought.has(ref)) sought.set(ref, { id: id(), name: name.slice(0, 120) || href!, href, list, found: null });
        return undefined;
      });
      const near = tripCenter(store);
      await each([...sought.values()].slice(0, lookupsPerDocument), lookupsAtOnce, async find => {
        find.found = await lookup({ name: find.name, href: find.href, near }, env.GOOGLE_MAPS_API_KEY);
        find.tried = true;
      });
      for (const [ref, find] of sought) if (find.href || find.found) {
        saved.set(ref, find.id);
        finds.push(find);
      }
      ready = visit(ref => (saved.has(ref) ? `?item=${saved.get(ref)}` : undefined));
    }
    limit(ready);
    return {
      stored,
      commit(source) {
        // Someone can have saved the same place during the lookups. Then the text points at theirs.
        for (const find of finds) {
          const item = suggest(store, author, { ...find, source });
          if (item !== find.id) ready = ready.replaceAll(`?item=${find.id}`, `?item=${item}`);
        }
        for (const poll of polls) store.addPoll(poll.id, poll.several);
        const photos = finds.flatMap(({ id, found }) => (found?.photos.length ? [{ id, photos: found.photos }] : []));
        if (photos.length) ctx.later(addMissingPhotos(ctx, photos));
        if (finds.some(find => !find.tried)) ctx.later(fillItems(ctx, 100));
        return { text: ready, receipt: strict ? receipt(ready, store.setting("trip") ? tripState(store, author.id) : undefined, new Set(finds.map(find => find.id))) : [] };
      },
    };
  } catch (error) {
    if (stored.length) await env.FILES.delete(stored).catch(console.error);
    throw error;
  }
}

function checkFacts(text: string, trip: Trip | undefined, store: Store) {
  const problems: string[] = [];
  parseDoc(text).parts.forEach(part => {
    if (part.kind !== "items" && !(part.kind === "chart" && "show" in part)) return;
    if (!trip) return void problems.push("Items need trip planning, which is off in this workspace.");
    const items = part.groups.flatMap(group => group.entries).flatMap(row => {
      const item = row.item && findItem(trip, row.item)?.item;
      if (row.item && !item) problems.push(`“${row.name}” points at ?item=${row.item}, which doesn’t exist. Read workspace_state({include:["lists"]}), or link it by its URL instead.`);
      return item || [];
    });
    if (part.kind === "items" && part.list && !store.sql("SELECT 1 FROM lists WHERE id=?", part.list).length) problems.push(`There is no list ${part.list}.`);
    const names = part.kind === "items" ? part.show ?? [] : [part.show];
    const extra = names.filter(name => !factKeys.includes(name) && !items.some(item => item.extras?.some(([label]) => label.toLowerCase() === name.toLowerCase())));
    if (extra.length) problems.push(`No item here has “${extra.join(", ")}”. show= takes ${factKeys.join(", ")}, or the label of an extra.`);
  });
  return problems;
}

/** What an agent should know after saving, so it doesn't have to read everything back. */
function receipt(text: string, trip: Trip | undefined, found: Set<string>) {
  const notes: string[] = [], told = new Set<string>();
  parseDoc(text).parts.forEach((part, i) => {
    if (part.kind !== "items") return;
    for (const { date, rows } of viewItems(part, trip)) for (const { item, name, warnings, gone } of rows) {
      if (gone) notes.push(`“${name}” was deleted.`);
      if (!item) continue;
      if (found.has(item.id) && !told.has(item.id)) {
        told.add(item.id);
        const { rating, price, facts } = itemLead(item, { rates: null });
        const known = [rating && `★ ${rating}`, price, ...facts].filter(Boolean).join(", ");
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

type Pictures = { id: string; photos: string[]; expected?: string };

/** Copies covers first, then galleries. Each batch owns only the new files it just copied. */
async function addMissingPhotos({ store, env, space, changed, alive }: Context, items: Pictures[]) {
  const batch = async (addresses: (item: Pictures) => string[]) => {
    const copies = new Map<Pictures, string[]>();
    await each(items.flatMap(item => addresses(item).map(address => ({ item, address }))), 6, async ({ item, address }) => {
      const photo = await copyPhoto(env.FILES, space, address, env.GOOGLE_MAPS_API_KEY);
      if (photo) copies.set(item, [...(copies.get(item) ?? []), photo]);
    });
    let any = false;
    try {
      for (const [item, photos] of copies) {
        if (alive() && addPhotos(store, item.id, photos, item.expected)) {
          any = true;
          copies.delete(item);
        }
      }
      if (any) changed();
    } finally {
      if (copies.size) await discard(env.FILES, space, [...copies.values()].flat().map(photo => photo.slice(5)));
    }
  };
  await batch(item => item.photos.slice(0, 1));
  if (alive()) await batch(item => item.photos.slice(1));
}

/** Looks up items people added or that are due for another look. */
export async function fillItems(ctx: Context, limit = 20) {
  const { store, env, changed, alive } = ctx;
  const due = dueItems(store, limit), near = tripCenter(store);
  if (!due.length) return 0;
  const photos: Pictures[] = [];
  const results = new Map<string, Found | null>();
  await each(due, lookupsAtOnce, async item => {
    results.set(item.id, await lookup({ name: item.name, href: item.href, origin: item.origin, near }, env.GOOGLE_MAPS_API_KEY));
  });
  if (!alive()) return 0;
  store.atomic(() => {
    for (const item of due) {
      const found = results.get(item.id)!;
      const expected = fill(store, item.id, found, item.expected);
      if (!expected || item.hasPhotos) continue;
      const own = item.photo && !item.photo.startsWith("file:") ? [item.photo] : [];
      const all = [...own, ...(found?.photos ?? [])];
      if (all.length) photos.push({ id: item.id, expected, photos: all });
    }
  });
  changed();
  await addMissingPhotos(ctx, photos);
  return due.length;
}

const day = 86_400_000;
/** When the next listings should be read again. */
export function nextLookup(store: Store) {
  if (!store.setting("trip")) return null;
  const next = Number(store.setting("lookup"));
  return next || (dueItems(store, 1).length ? store.now() : null);
}
export async function refreshItems(ctx: Context) {
  const { store, alive } = ctx;
  // Set first, so a crash waits instead of starting over at once.
  store.setSetting("lookup", String(store.now() + day));
  const done = await fillItems(ctx);
  if (!alive() || !done) return;
  if (dueItems(store, 1).length) store.setSetting("lookup", String(store.now() + 30_000));
  ctx.schedule();
}

/** Replaces exact pieces of a saved document. */
export function editText(text: string, edits: { old: string; new: string }[], read: string) {
  return edits.reduce((current, { old, new: next }, i) => {
    const count = current.split(old).length - 1;
    if (count === 1) return current.replace(old, () => next);
    throw new Problem(`Not saved. edits[${i}].old is there ${count} times and has to be there once. Links were replaced by ?item=ID and HTML by key= when it was saved, so read it first: ${read}.`);
  }, text);
}
/** Puts the HTML back into its blocks, to read or edit a document as it was written. */
export async function withHtml({ env, space }: Context, text: string) {
  const bodies = new Map(await Promise.all(htmlKeys(text).map(async key => [key, (await storedHtml(env.FILES, space, key))?.html] as const)));
  return rewriteBlocks(text, ({ name, args }) => {
    const key = name === "html" && /(?:^|\s)key=([\w-]+)/.exec(args)?.[1], html = key && bodies.get(key);
    return html ? { args: args.replace(/(?:^|\s)key=\S+/, "").trim(), body: html } : undefined;
  });
}
