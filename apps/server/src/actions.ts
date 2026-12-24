import { z } from "zod";
import { canDeleteMessage, maxEmoji, patchPreferences, type Artifact, type Member, type Message, type Origin, type PreferencesPatch } from "@repo/shared";
import { directory, type Bindings } from "./api.ts";
import { maxInlinePayload, type ArchiveEntry } from "./archive.ts";
import { digest, Problem, requireThat } from "./db.ts";
import { content, decodeBase64, discard, download, hasImageSignature, isImage, savePage, upload, uploadAvatar } from "./files.ts";
import { editText, fillItems, prepareDocument, type Prepared } from "./documents.ts";
import { attachFiles, dueItems, needsAdmin, restoreTrip, tripOff, updateLists } from "./lists.ts";
import { cachedLinkPreview, previewImage } from "./preview.ts";
import { exchangeRates } from "./rates.ts";
import * as input from "./input.ts";
import { key, cursor, parse } from "./input.ts";
import { appleReady } from "./apns.ts";
import { appleEndpoint, checkEndpoint } from "./outbound.ts";
import type { Store } from "./store.ts";

export type Actor = { member: Member; session: string; expires: number };
export type Context = {
  store: Store;
  env: Bindings;
  space: string;
  changed: (message?: Message, event?: "post" | "edit", deleted?: Message[]) => void;
  progressChanged: () => void;
  personal: (member: string) => void;
  /** Has every app load the workspace again. */
  resync: () => void;
  /** Someone read messages in one session, so the count on their other devices changes. */
  read: (member: string, session: string) => void;
  schedule: () => void;
  /** Finishes work after the answer went out. */
  later: (work: Promise<unknown>) => void;
  /** False once the workspace is deleted. */
  alive: () => boolean;
  setStatus?: (agent: string, channel: string, text: string) => void;
  /** Closes the connections of people who are no longer in the workspace. */
  disconnect: (members: string[]) => void;
  /** Ends a huddle whose channel is gone. */
  endHuddle: (channel: string) => void;
};

const json = (body: unknown = { ok: true }) => Response.json(body, { headers: { "cache-control": "no-store" } });
const uuid = z.uuid();

export function requestOrigin(request: Request, development: boolean) {
  const url = new URL(request.url);
  const host = (
    development
      ? (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
      : request.headers.get("host")
  )?.split(",")[0].trim();
  const proto = (
    development
      ? (request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", ""))
      : "https"
  ).split(",")[0].trim();
  return host ? `${proto}://${host}` : url.origin;
}

export function updateActivity(ctx: Context, agent: string, { channel, reply, text }: z.infer<typeof input.agentActivity>) {
  ctx.store.channel(channel, agent);
  // Background jobs share an agent identity with workers answering individual messages.
  if (reply === undefined) ctx.setStatus?.(agent, channel, text);
  else if (ctx.store.deliveries.updateProgress(agent, channel, text, reply)) ctx.progressChanged();
  return { ok: true, channel, reply, text };
}

export type MessageEdit = {
  text?: string;
  files?: File[];
  removeFiles?: string[];
};

/** An agent has the say of its owner. Only a person's own session can carry the `stefan` role. */
export function isAdmin({ store, env, space }: Context, { member, session }: Pick<Actor, "member" | "session">) {
  const person = member.kind === "agent" ? store.owner(member.id).id : member.id;
  return directory(env).isAdmin(space, person, member.kind === "human" ? session : "");
}

export async function changeLists(ctx: Context, actor: Actor, body: unknown, notify: (personal: boolean) => void) {
  const result = updateLists(ctx.store, actor.member, body, notify, needsAdmin(body) && await isAdmin(ctx, actor));
  // Whatever was just added gets its rating, hours and photos while people already see it.
  if (dueItems(ctx.store, 1).length) ctx.later(fillItems(ctx, 100));
  return result;
}

export async function deleteChannel(ctx: Context, actor: Actor, channel: string) {
  requireThat(await isAdmin(ctx, actor), "Only an admin can delete a channel.", 403);
  const { store, env, space, changed, endHuddle } = ctx;
  const snapshot = () => JSON.stringify(store.channelSnapshot(channel));
  let saved = snapshot(), stored: string | undefined;
  const dump = saved.length > maxInlinePayload ? `archive/${crypto.randomUUID()}` : undefined;
  try {
    // Someone can post while the dump uploads, and what they wrote has to be in it.
    while (dump && stored !== saved) {
      await env.FILES.put(`${space}/${dump}`, saved);
      stored = saved;
      saved = snapshot();
    }
  } catch (error) {
    if (dump) await discard(env.FILES, space, [dump]);
    throw error;
  }
  store.deleteChannel(channel, actor.member.id, dump);
  endHuddle(channel);
  changed();
}

/** A page or message belongs to whoever made it, and what an agent made to its owner too. */
function owns(store: Store, member: string, author: string) {
  return author === member || store.sql("SELECT 1 FROM integrations WHERE agent=? AND owner=?", author, member).length > 0;
}

/** Someone can delete the pages their own agent made, whoever changed them since. An admin can delete any. */
export async function deletePage(ctx: Context, actor: Actor, id: string) {
  const { store, changed } = ctx;
  const { member } = actor;
  const page = store.versions(id).at(-1);
  requireThat(page, "Page not found.", 404);
  requireThat(owns(store, member.id, page.author) || await isAdmin(ctx, actor), "Only an admin can delete a page someone else’s agent made.", 403);
  store.deletePage(id, member.id);
  changed();
}

/** An archive entry with everything it holds, wherever that is stored. */
export async function readArchive({ store, env, space }: Context, id: string): Promise<ArchiveEntry> {
  const entry = store.archive.entry(id);
  const { dump } = entry.payload as { dump?: string };
  if (!dump) return entry;
  const file = await env.FILES.get(`${space}/${dump}`);
  requireThat(file, "What this entry held is no longer stored.", 410);
  return { ...entry, payload: JSON.parse(await file.text()) };
}

/** Undoes a deletion, merge or edit. It takes the same say as the change itself did. */
export async function restoreArchive(ctx: Context, actor: Actor, id: string, fields?: string[]) {
  const { store, env, space, changed } = ctx;
  const { member } = actor;
  const { payload, op, kind, entity } = await readArchive(ctx, id);
  requireThat(!fields || op === "edit", "`fields` only applies to an edit.");
  if (op === "delete" && (kind === "list" || kind === "channel"))
    requireThat(await isAdmin(ctx, actor), `Only an admin can restore a ${kind}.`, 403);
  if (kind === "page" || kind === "message") {
    const author = kind === "message" ? store.messageAuthor(Number(entity))
      : (payload as { versions: { author: string }[] }).versions[0].author;
    const own = owns(store, member.id, author) || (member.kind === "agent" && owns(store, store.owner(member.id).id, author));
    requireThat(own || await isAdmin(ctx, actor), `Only its author or an admin can restore this ${kind}.`, 403);
  }
  // Someone can have restored or added to the entry during those checks. Only a dump never changes.
  const current = store.archive.entry(id);
  const entry = "dump" in (current.payload as object) ? { ...current, payload } : current;
  const restored = store.atomic(() => {
    if (kind === "item" || kind === "list" || kind === "plan") return void restoreTrip(store, member, entry, fields);
    return store.restore(entry, member, fields);
  });
  if (kind === "channel") ctx.resync();
  else if (restored) changed(restored.message, op === "edit" ? "edit" : undefined, restored.removed);
  else changed();
  await discard(env.FILES, space, store.archive.unused(entry.keys));
  return { restored: id, kind, entity };
}

export async function editMessage(
  ctx: Context,
  member: string,
  seq: number,
  update: MessageEdit | null,
  as: { admin?: boolean; editor?: string } = {},
) {
  const { store, changed, env, space } = ctx;
  if (update === null) {
    const { message } = store.edit(member, seq, null, as);
    changed(message);
    return { message, receipt: [] as string[] };
  }

  requireThat(
    update.text !== undefined || !!update.files?.length || !!update.removeFiles?.length,
    "Supply text, edits, attachments or removeFiles to edit.",
  );
  // Validate permissions and bounds before writing HTML or files to R2.
  const current = store.message(seq);
  requireThat(current.author === member, "Only the author can edit this message.", 403);
  requireThat(!current.deleted, "This message has been removed.", 410);
  requireThat(current.origin !== "email" && current.origin !== "webhook", "Forwarded messages cannot be edited.");

  const removeSet = new Set(update.removeFiles ?? []);
  if (removeSet.size) {
    const existingKeys = new Set(current.files.map(file => file.key));
    for (const fileKey of removeSet) requireThat(existingKeys.has(fileKey), "Attachment not found on this message.", 404);
  }
  const keptCount = current.files.filter(file => !removeSet.has(file.key)).length;
  const addFiles = update.files ?? [];
  requireThat(keptCount + addFiles.length <= 10, "Attach up to 10 files, each at most 20 MB.");
  const nextText = update.text !== undefined ? update.text : current.text;
  requireThat(nextText || keptCount + addFiles.length > 0, "A message cannot be empty.");

  const cleanup: string[] = [];
  try {
    const prepared = update.text === undefined ? undefined : await prepareDocument(ctx, store.member(as.editor ?? member), update.text, "card", () => current.text);
    cleanup.push(...(prepared?.stored ?? []));
    const uploaded = addFiles.length ? await upload(env.FILES, space, addFiles) : [];
    for (const file of uploaded) cleanup.push(`${space}/${file.key}`);

    const latest = store.message(seq);
    requireThat(!prepared || latest.text === current.text, "Not saved. The message changed meanwhile. Read it again.", 409);
    const latestFiles = latest.files;
    const remainingFiles = removeSet.size ? latestFiles.filter(file => !removeSet.has(file.key)) : latestFiles;
    const nextFiles = removeSet.size || uploaded.length ? [...remainingFiles, ...uploaded] : undefined;
    if (nextFiles) requireThat(nextFiles.length <= 10, "Attach up to 10 files, each at most 20 MB.");

    const { message, removed, unchanged, receipt } = store.atomic(() => {
      const result = store.edit(member, seq, { text: prepared?.stage(), files: nextFiles }, as);
      return { ...result, receipt: result.unchanged ? [] : prepared?.commit() ?? [] };
    });
    if (unchanged) {
      if (cleanup.length) await env.FILES.delete(cleanup).catch(console.error);
      return { message, receipt };
    }
    cleanup.length = 0;
    prepared?.finish?.();
    changed(message, "edit", removed);
    return { message, receipt };
  } catch (error) {
    if (cleanup.length) await env.FILES.delete(cleanup).catch(console.error);
    throw error;
  }
}

export async function sendMessage(
  ctx: Context,
  me: Member,
  message: z.infer<typeof input.post>,
  files: File[],
  origin: Origin,
) {
  const { store, env, space, changed } = ctx;
  const clientId = message.clientId ?? crypto.randomUUID();
  const duplicate = store.duplicate(me.id, clientId);
  if (duplicate) return { message: duplicate, receipt: [] as string[] };
  store.authorizePost(message.channel, me.id, message.reply, message.thread);
  requireThat(message.text || files.length, "Write something or attach a file.");
  const cleanup: string[] = [];
  try {
    // Mail and webhooks are someone else's words. Nothing in them is a block of ours. The apps never read mail as Markdown.
    const plain = origin === "webhook" ? message.text.replace(/^(?=:::)/gm, "\\") : message.text;
    const prepared: Prepared | undefined = origin === "human" || origin === "agent" ? await prepareDocument(ctx, me, message.text, "card") : undefined;
    cleanup.push(...(prepared?.stored ?? []));
    const uploaded = files.length ? await upload(env.FILES, space, files) : [];
    for (const file of uploaded) cleanup.push(`${space}/${file.key}`);
    const prior = store.duplicate(me.id, clientId);
    if (prior) {
      if (cleanup.length) await env.FILES.delete(cleanup).catch(console.error);
      return { message: prior, receipt: [] as string[] };
    }
    store.authorizePost(message.channel, me.id, message.reply, message.thread);
    const { result, receipt } = store.atomic(() => {
      const result = store.post({
        author: me.id, clientId, channel: message.channel, reply: message.reply, thread: message.thread,
        text: prepared?.stage() ?? plain, at: store.now(), origin, files: uploaded,
      });
      return { result, receipt: prepared?.commit() ?? [] };
    });
    cleanup.length = 0;
    prepared?.finish?.();
    if (result.origin === "agent" && !message.reply) ctx.setStatus?.(me.id, message.channel, "");
    changed(result, "post");
    return { message: result, receipt };
  } catch (error) {
    if (cleanup.length) await env.FILES.delete(cleanup).catch(console.error);
    throw error;
  }
}

export async function publishArtifact(
  ctx: Context, me: Member, inputPage: z.infer<typeof input.artifact>, base?: { page: Artifact; text: string },
) {
  const { store, env, space, changed } = ctx;
  const { content: body, ...page } = inputPage;
  store.authorizePost(page.channel, me.id);
  const previous = base?.page ?? (page.id ? store.versions(page.id)[0] : undefined);
  if (page.id) requireThat(previous?.channel === page.channel, "Page not found.", 404);
  const prepared = await prepareDocument(ctx, me, body, "artifact", previous &&
    (async () => base?.text ?? (await content(env.FILES, space, previous.key)).text()));
  const stored = prepared.stored;
  try {
    let text = prepared.stage();
    const key = await savePage(env.FILES, space, text, "markdown", "artifact");
    stored.push(`pages/${key}`);
    // The key is private until publication. A concurrent suggestion can change the ID in its text.
    for (let next = prepared.stage(); next !== text; next = prepared.stage()) {
      text = next;
      await savePage(env.FILES, space, text, "markdown", "artifact", key);
    }
    const result = store.atomic(() => {
      requireThat(!page.id || store.versions(page.id)[0]?.key === previous?.key, "Not saved. The page changed meanwhile. Read it again.", 409);
      const published = store.publish(me, { ...page, key, html: prepared.html });
      return { ...published, receipt: prepared.commit(published.id) };
    });
    stored.length = 0;
    prepared.finish?.();
    changed();
    return result;
  } catch (error) {
    if (stored.length) await env.FILES.delete(stored).catch(console.error);
    throw error;
  }
}

/** Changes pieces of a page and publishes the result as its next version. */
export async function editArtifact(ctx: Context, me: Member, { id, title, edits }: { id: string; title?: string; edits: { old: string; new: string }[] }) {
  const latest = ctx.store.versions(id)[0];
  requireThat(latest, "Page not found.", 404);
  const text = await (await content(ctx.env.FILES, ctx.space, latest.key)).text();
  return publishArtifact(ctx, me, {
    id, channel: latest.channel, title: title ?? latest.title, content: editText(text, edits, `read_artifact({id:"${id}"})`),
  }, { page: latest, text });
}

async function messageRequest(req: Request) {
  if (req.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await req.formData();
    const data = JSON.parse(String(form.get("data")));
    return { data, files: form.getAll("file") as File[] };
  }
  return { data: await req.json(), files: [] as File[] };
}

export async function addEmoji(
  { store, env, space, changed }: Context,
  rawName: unknown,
  file: File,
  verifySignature = false,
) {
  const name = parse(input.custom, rawName);
  requireThat(
    isImage(file.type) && file.size > 0 && file.size <= maxEmoji,
    "Choose a PNG, JPEG, GIF, WebP or AVIF under 2 MB.",
  );
  if (verifySignature) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    requireThat(hasImageSignature(bytes, file.type), "Choose a PNG, JPEG, GIF, WebP or AVIF under 2 MB.");
  }
  requireThat(!store.sql("SELECT 1 FROM emoji WHERE name=?", name).length, "That emoji already exists.", 409);
  const [image] = await upload(env.FILES, space, [file]);
  const inserted = store.sql("INSERT OR IGNORE INTO emoji VALUES(?,?) RETURNING name", name, image.key);
  if (!inserted.length) {
    await env.FILES.delete(`${space}/${image.key}`).catch(console.error);
    throw new Problem("That emoji already exists.", 409);
  }
  store.bump();
  changed();
  return { name, key: image.key };
}

export function savePreferences({ store, personal }: Context, memberId: string, changes: PreferencesPatch) {
  const preferences = patchPreferences(store.preferences(memberId), changes);
  store.sql("UPDATE members SET preferences=? WHERE id=?", JSON.stringify(preferences), memberId);
  personal(memberId);
  return preferences;
}

export async function saveProfile(
  { store, env, space, changed }: Context,
  target: string,
  { name, handle, avatarBase64, avatarMimeType }: z.infer<typeof input.profile>,
) {
  let avatar: string | undefined;
  if (avatarBase64) {
    requireThat(avatarMimeType, "Supply avatarMimeType with avatarBase64.");
    avatar = await uploadAvatar(env.FILES, space, decodeBase64(avatarBase64), avatarMimeType);
  }
  requireThat(name !== undefined || handle !== undefined || avatar !== undefined, "Supply a name, handle or avatar.");
  let saved;
  try {
    saved = store.updateProfile(target, { name, handle, avatar });
  } catch (error) {
    // A handle can be taken while the avatar is uploading.
    if (avatar) await env.FILES.delete(`${space}/${avatar}`).catch(console.error);
    throw error;
  }
  const { member, previousAvatar } = saved;
  changed();
  // A cleanup failure must not turn an already visible profile change into a failed save.
  if (previousAvatar) await env.FILES.delete(`${space}/${previousAvatar}`).catch(console.error);
  return member;
}

export async function actions(req: Request, actor: Actor, ctx: Context) {
  const { space, store, env, changed, personal, schedule } = ctx;
  const { member: me, session } = actor;
  const { pathname, searchParams: query } = new URL(req.url);
  const path = pathname.split("/").pop();
  const agent = () => requireThat(me.kind === "agent", "Only an agent can do this.", 403);
  const channelId = () => parse(key, query.get("channel"));
  const { sql, deliveries } = store;
  switch (`${req.method} ${path}`) {
    case "GET preview": {
      const url = parse(z.string().max(4096), query.get("url") ?? "");
      const result = await cachedLinkPreview(store, url);
      return Response.json(result, {
        headers: { "cache-control": result ? "private, max-age=3600" : "private, max-age=300" },
      });
    }
    case "POST preview": {
      const { url } = parse(z.object({ url: z.string().max(4096) }), await req.json());
      return json(await cachedLinkPreview(store, url));
    }
    case "GET preview-image":
      return previewImage(query.get("url") ?? "");
    case "GET state":
      return json(store.state(me.id));
    case "GET history": {
      const before = query.get("before");
      const thread = query.get("thread");
      const cursorBefore = before ? parse(cursor, Number(before)) : undefined;
      if (thread) return json(store.threadHistory(channelId(), parse(cursor, Number(thread)), cursorBefore));
      return json(store.topHistory(channelId(), cursorBefore));
    }
    case "GET message": {
      const seq = parse(cursor, Number(query.get("seq")));
      return Response.json(store.message(seq), { headers: { "cache-control": "private, max-age=60" } });
    }
    case "POST invite": {
      requireThat(me.kind === "human", "Only people can issue invitations.", 403);
      const { reset } = parse(z.object({ reset: z.boolean().default(false) }), await req.json());
      return json(await directory(env).invite(space, reset));
    }
    case "POST remove-member": {
      const { member: target } = parse(z.strictObject({ member: key }), await req.json());
      requireThat(me.kind === "human", "Only people can remove someone.", 403);
      const { kind, removed } = store.member(target);
      requireThat(!removed, "They already left this workspace.", 410);
      const own = target === me.id || sql("SELECT 1 FROM integrations WHERE agent=? AND owner=?", target, me.id).length > 0;
      requireThat(own || await isAdmin(ctx, actor), "Only an admin can remove someone.", 403);
      // The directory comes first, so nothing can grant the access back in between.
      if (kind === "human") await directory(env).leave(space, target, target !== me.id);
      ctx.disconnect(store.removeMember(target));
      changed();
      return json();
    }
    case "POST channels": {
      const data = parse(input.channel, await req.json());
      const id = store.createChannel(data.name, data.description);
      changed();
      return json(store.channel(id, me.id));
    }
    case "PATCH channels": {
      const { channel, ...patch } = parse(input.channelEdit, await req.json());
      store.editChannel(channel, patch);
      changed();
      return json(store.channel(channel, me.id));
    }
    case "DELETE channels":
      await deleteChannel(ctx, actor, parse(z.strictObject({ channel: key }), await req.json()).channel);
      return json();
    case "POST dm": {
      const { agent } = parse(z.object({ agent: key }), await req.json());
      const id = store.direct(me, agent);
      changed();
      return json({ id });
    }
    case "POST continue": {
      deliveries.continueDirect(me, parse(z.object({ channel: key }), await req.json()).channel);
      changed();
      schedule();
      return json();
    }
    case "POST messages":
    case "POST webhook": {
      const { data, files } = await messageRequest(req);
      const message = parse(input.post, data);
      const webhook = path === "webhook";
      if (webhook) agent();
      return json((await sendMessage(ctx, me, message, files, webhook ? "webhook" : me.kind)).message);
    }
    case "PATCH messages": {
      const { seq, text } = parse(input.edit, await req.json());
      return json((await editMessage(ctx, me.id, seq, { text })).message);
    }
    case "DELETE messages": {
      const { seq } = parse(z.object({ seq: cursor }), await req.json());
      const removed = store.message(seq);
      const admin = me.kind === "human" && !canDeleteMessage(removed, me) && await isAdmin(ctx, actor);
      return json((await editMessage(ctx, me.id, seq, null, { admin })).message);
    }
    case "POST reaction": {
      const { seq, emoji } = parse(input.reaction, await req.json());
      const message = store.react(me.id, seq, emoji);
      changed(message);
      return json(message);
    }
    case "POST emoji": {
      const form = await req.formData();
      const file = form.get("file");
      requireThat(file instanceof File, "Choose a PNG, JPEG, GIF, WebP or AVIF under 2 MB.");
      return json(await addEmoji(ctx, form.get("name"), file));
    }
    case "GET file":
      return download(env.FILES, space, parse(uuid, query.get("key")), req.headers);
    // A page's text. Older pages were HTML, and read as one block of it.
    case "GET document":
      return content(env.FILES, space, parse(uuid, query.get("key")));
    case "POST poll": {
      const { poll, choice, on } = parse(input.pollVote, await req.json());
      requireThat(me.kind === "human", "Only people vote here.", 403);
      store.votePoll(me.id, poll, choice, on);
      changed();
      return json();
    }
    case "GET artifacts":
      return json(store.versions(parse(key, query.get("id"))));
    case "POST artifacts": {
      agent();
      return json(await publishArtifact(ctx, me, parse(input.artifact, await req.json())));
    }
    case "DELETE artifacts":
      await deletePage(ctx, actor, parse(z.strictObject({ id: key }), await req.json()).id);
      return json();
    case "POST attach": {
      const form = await req.formData(), files = form.getAll("file").filter(file => file instanceof File);
      const item = parse(key, form.get("item"));
      requireThat(store.setting("trip"), tripOff, 403);
      requireThat(files.length, "Choose a file.");
      const uploaded = await upload(env.FILES, space, files);
      try {
        store.atomic(() => attachFiles(store, me, item, uploaded));
      } catch (error) {
        await discard(env.FILES, space, uploaded.map(file => file.key));
        throw error;
      }
      changed();
      return json();
    }
    case "POST lists":
      return json(await changeLists(ctx, actor, await req.json(), own => (own ? personal(me.id) : changed())));
    case "POST features": {
      const { trip } = parse(z.strictObject({ trip: z.boolean() }), await req.json());
      // Switching it off hides the lists. Nothing is deleted.
      store.setSetting("trip", trip ? "1" : null);
      store.bump();
      changed();
      return json();
    }
    case "GET rates": {
      const rates = await exchangeRates(store);
      return rates
        ? Response.json(rates, { headers: { "cache-control": "private, max-age=3600" } })
        : json(null);
    }
    case "POST read": {
      const { channel, seq } = parse(z.object({ channel: key, seq: cursor }), await req.json());
      const { last, unread } = store.channel(channel, me.id);
      store.markRead(me.id, channel, Math.min(seq, last));
      personal(me.id);
      if (unread) ctx.read(me.id, session);
      return json();
    }
    case "POST preferences": {
      const changes = parse(input.preferences, await req.json());
      return json(savePreferences(ctx, me.id, changes));
    }
    case "GET push-key":
      return json({ key: (await directory(env).vapid()).publicKey });
    case "POST push-status": {
      const { endpoint } = parse(z.object({ endpoint: z.string() }), await req.json());
      return json({
        enabled: !!sql(
          "SELECT 1 FROM subscriptions WHERE endpoint=? AND member=? AND session=?",
          endpoint,
          me.id,
          session,
        ).length,
      });
    }
    case "POST push": {
      requireThat(session, "Sign in to enable push.", 403);
      const body = await req.json();
      const apple = input.appleDevice.safeParse(body).data;
      if (apple) requireThat(appleReady(env), "Notifications for the iOS app aren’t set up on this server yet.", 503);
      const subscription = apple ?? parse(input.subscription, body);
      const endpoint = "apple" in subscription ? appleEndpoint(subscription.apple) : subscription.endpoint;
      if (!apple) checkEndpoint(endpoint, false);
      sql(
        "INSERT OR REPLACE INTO subscriptions VALUES(?,?,?,?)",
        endpoint,
        me.id,
        session,
        JSON.stringify(subscription),
      );
      return json();
    }
    case "DELETE push": {
      const { endpoint } = parse(z.object({ endpoint: z.string() }), await req.json());
      sql("DELETE FROM subscriptions WHERE endpoint=? AND member=?", endpoint, me.id);
      return json();
    }
    case "POST agent-setup": {
      const { agent: target } = parse(input.agentSetup, await req.json());
      const claimToken = `${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`;
      const { expiresAt } = store.createClaim(me.id, await digest(claimToken), target ?? null);
      return json({ token: claimToken, expiresAt, ...(target && { agent: target }) });
    }
    case "POST profile":
    case "PATCH profile": {
      const { member: target = me.id, ...parsed } = parse(input.profile, await req.json());
      if (parsed.handle !== undefined) requireThat(me.kind === "agent" && target === me.id, "Only agents can set their own handle.", 403);
      if (target === me.id && me.kind === "human")
        requireThat(env.APP_ENV === "development" && env.LOCAL_SSO !== "true", "Edit your profile at auth.stf.lol.", 403);
      if (target !== me.id) {
        requireThat(
          parsed.name === undefined && sql("SELECT 1 FROM integrations WHERE agent=? AND owner=?", target, me.id).length,
          "You can only change your own avatar or one of your agents’ avatars.",
          403,
        );
      }
      return json(await saveProfile(ctx, target, parsed));
    }
    case "POST status": {
      agent();
      return json(updateActivity(ctx, me.id, parse(input.agentActivity, await req.json())));
    }
    case "POST integration": {
      const { agent, endpoint, secret, ...rules } = parse(input.config, await req.json());
      if (endpoint) checkEndpoint(endpoint, env.APP_ENV === "development");
      deliveries.settings(me.id, agent, rules, endpoint, secret);
      changed();
      schedule();
      return json();
    }
    case "POST pause": {
      const { agent, paused } = parse(z.object({ agent: key, paused: z.boolean() }), await req.json());
      requireThat(me.kind === "human" || me.id === agent, "Only a person or the agent itself can pause it.", 403);
      deliveries.pause(agent, paused);
      changed();
      schedule();
      return json();
    }
    default:
      throw new Problem("Not found.", 404);
  }
}
