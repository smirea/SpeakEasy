import {
  shouldNotify,
  agentLimit,
  canDeleteMessage,
  defaultPreferences,
  excerpt,
  availableHandle,
  historyLimit,
  type Artifact,
  type Channel,
  type Emoji,
  type FileRef,
  type Identity,
  type LinkPreview,
  type Member,
  type Message,
  type Notice,
  type Preferences,
  type Polls,
  type State,
  type Sync,
  type ThreadContext,
  type ThreadSummary,
  type WakeChannels,
} from "@repo/shared";
import { emojiBySlug } from "@repo/shared/emoji";
import { Archive, changes, mediaKeys, type ArchiveEntry } from "./archive.ts";
import { id, migrate, requireThat, withoutCard, type SQL, type Value } from "./db.ts";
import { tripState } from "./lists.ts";
import type { WorkspaceFeatures } from "./skill.ts";
import { Deliveries } from "./wakes.ts";

type ChannelRow = Pick<Channel, "id" | "name" | "description"> & { dm: string | null; streak: number };
type MemberRow = Omit<Member, "avatar" | "aliases" | "removed"> & { avatar: string | null; aliases: string | null; removed: number };
const memberQuery = `SELECT id,name,handle,kind,avatar,removed,
  (SELECT group_concat(handle) FROM member_aliases WHERE member=members.id) AS aliases FROM members`;
type MessageRow = Omit<Message, "quote" | "files" | "reactions" | "deleted" | "progress" | "thread" | "threadSummary" | "editor" | "html"> & {
  editor: string | null;
  html: string | null;
  reply: number | null;
  thread: number | null;
  progress: string | null;
  files: string;
  reactions: string;
  deleted: number;
};
type PageRow = Omit<Artifact, "creator">;
/** The list items that came from a deleted page, to link again. */
type Sources = { id: string; source: string }[];
type PageArchive = { versions: PageRow[]; sources: Sources };
type ChannelArchive = { channel: ChannelRow; aliases: string[]; messages: MessageRow[]; pages: PageRow[]; sources: Sources };
type MessageArchive = { message: MessageRow };
export type Login = { digest: string; expires: number };
export type EditPatch = {
  text?: string;
  files?: FileRef[];
};
export type Post = Omit<Message, "seq" | "quote" | "edited" | "deleted" | "reactions" | "progress" | "threadSummary"> & {
  reply?: number;
  thread?: number;
};

export const historyQuery = "SELECT * FROM messages WHERE channel=? AND seq<? ORDER BY seq DESC LIMIT ?";
export const topHistoryQuery = "SELECT * FROM messages WHERE channel=? AND thread IS NULL AND seq<? ORDER BY seq DESC LIMIT ?";
export const threadHistoryQuery = "SELECT * FROM messages WHERE thread=? AND seq<? ORDER BY seq DESC LIMIT ?";
export const threadSummaryQuery = "SELECT seq,author,at FROM messages WHERE thread=? AND deleted=0 ORDER BY seq DESC";
export const answersQuery = "SELECT * FROM messages WHERE answerTo=? AND deleted=0";
export const changesQuery = "SELECT * FROM messages WHERE changed>? ORDER BY changed LIMIT 251";
const unread = "FROM messages WHERE channel=? AND seq>? AND author<>? AND deleted=0";
export const unreadQuery = `SELECT count(*) AS total ${unread}`;
export const unreadNoticesQuery = `SELECT channel,author,origin,text,thread,
  (SELECT author FROM messages parent WHERE parent.seq=messages.reply) AS quoted ${unread}`;
export const memberReadsQuery = "SELECT channel,seq FROM reads WHERE member=?";
export const prunePreviewsQuery = "DELETE FROM link_previews WHERE at<?";

const previewHitTtl = 24 * 3600_000;
const previewMissTtl = 15 * 60_000;

export class Store {
  readonly deliveries: Deliveries;
  readonly archive: Archive;
  constructor(
    readonly sql: SQL,
    readonly now = Date.now,
    /** Runs all of something or, when it throws, none of it. */
    readonly atomic: <T>(run: () => T) => T = run => run(),
  ) {
    atomic(() => migrate(sql));
    this.deliveries = new Deliveries(this);
    this.archive = new Archive(this);
  }
  seq() {
    return this.sql<{ seq: number }>("SELECT seq FROM revision WHERE singleton=1")[0].seq;
  }
  bump() {
    return this.sql<{ seq: number }>("UPDATE revision SET seq=seq+1 WHERE singleton=1 RETURNING seq")[0].seq;
  }
  grant(user: Identity, sessions: Login[]) {
    const { sql } = this;
    const known = sql<{ removed: number }>("SELECT removed FROM members WHERE id=?", user.id)[0];
    const fresh = !known || !!known.removed;
    if (!known) this.addMember(user.id, user.name, "human", user.email);
    else if (fresh) {
      sql("UPDATE members SET removed=0 WHERE id=?", user.id);
      this.bump();
    }
    if (fresh) this.catchUp(user.id);
    // Keep existing @handles stable across changes to the shared display name.
    const renamed = !!known && sql("UPDATE members SET name=?,email=? WHERE id=? AND (name<>? OR email IS NOT ?) RETURNING id",
      user.name, user.email, user.id, user.name, user.email).length > 0;
    if (renamed) this.bump();
    sql("DELETE FROM sessions WHERE expires<=?", this.now());
    sql("DELETE FROM subscriptions WHERE session NOT IN (SELECT digest FROM sessions WHERE member<>'' AND expires>?)", this.now());
    for (const login of sessions)
      sql("INSERT OR IGNORE INTO sessions VALUES(?,?,?)", login.digest, user.id, login.expires);
    return fresh || renamed;
  }
  /** Someone who joins can read everything from before, but none of it is waiting for them. */
  private catchUp(member: string) {
    for (const { id } of this.sql<{ id: string }>("SELECT id FROM channels"))
      this.markRead(member, id, this.lastSeq(id));
    this.sql("INSERT OR REPLACE INTO list_reads(member,seen) VALUES(?,?)", member, this.seq());
  }
  /** Ends someone's access, with that of the agents acting for them. Their messages keep their name. Returns everyone this removed. */
  removeMember(member: string) {
    const agents = this.sql<{ agent: string }>("SELECT agent FROM integrations WHERE owner=?", member).map(row => row.agent);
    const removed = [member, ...agents];
    for (const id of removed) {
      this.sql("UPDATE members SET removed=1,token=NULL WHERE id=?", id);
      this.sql("DELETE FROM sessions WHERE member=?", id);
      this.sql("DELETE FROM subscriptions WHERE member=?", id);
      this.sql("DELETE FROM agent_claims WHERE owner=? OR agent=?", id, id);
      this.deliveries.removeAgent(id);
    }
    this.bump();
    return removed;
  }
  authPhoto(member: string) {
    return this.sql<{ auth_photo: string | null }>("SELECT auth_photo FROM members WHERE id=?", member)[0]?.auth_photo;
  }
  setAuthPhoto(member: string, key: string | null, hash: string | null) {
    const previous = this.member(member).avatar;
    this.sql("UPDATE members SET avatar=?,auth_photo=? WHERE id=? AND kind='human'", key, hash, member);
    this.bump();
    return previous;
  }
  revoke(session: string, expires: number) {
    // A grant already in transit must not resurrect a signed-out session, even if it arrives last.
    this.sql("INSERT OR REPLACE INTO sessions VALUES(?,'',?)", session, expires);
    this.sql("DELETE FROM subscriptions WHERE session=?", session);
  }
  session(digest: string) {
    return this.sql<{ member: string; expires: number }>(
      "SELECT member,expires FROM sessions WHERE digest=? AND member<>'' AND expires>?",
      digest,
      this.now(),
    )[0];
  }
  private memberRow(row: MemberRow): Member {
    return {
      id: row.id,
      name: row.name,
      handle: row.handle,
      kind: row.kind,
      ...(row.aliases ? { aliases: row.aliases.split(",") } : {}),
      ...(row.avatar ? { avatar: row.avatar } : {}),
      ...(row.removed ? { removed: true as const } : {}),
    };
  }
  members() {
    return this.sql<MemberRow>(memberQuery + " ORDER BY rowid").map(row => this.memberRow(row));
  }
  member(member: string) {
    const found = this.sql<MemberRow>(memberQuery + " WHERE id=?", member)[0];
    requireThat(found, "Member not found.", 404);
    return this.memberRow(found);
  }
  owner(agent: string, message = "Only an agent with a human owner can act on an owner’s behalf.") {
    const row = this.sql<{ owner: string }>(
      "SELECT i.owner FROM integrations i JOIN members m ON m.id=i.owner WHERE i.agent=? AND m.kind='human'",
      agent,
    )[0];
    requireThat(row, message, 403);
    return this.member(row.owner);
  }
  private assignHandle(name: string, current?: Member, requested?: string) {
    if (current && !requested && (name === current.name ||
      this.sql("SELECT 1 FROM members WHERE id=? AND custom_handle=1", current.id).length)) return current.handle;
    const id = current?.id ?? null;
    const taken = (handle: string) => this.sql(
      "SELECT 1 FROM members WHERE handle=? AND id IS NOT ? UNION ALL SELECT 1 FROM member_aliases WHERE handle=? AND member IS NOT ?",
      handle, id, handle, id,
    ).length > 0;
    if (requested) requireThat(!taken(requested), "That handle is already taken.", 409);
    const handle = requested ?? availableHandle(name, taken);
    if (current && handle !== current.handle) {
      // A former handle in an old mention or DM bookmark must never point at another agent.
      this.sql("INSERT INTO member_aliases VALUES(?,?)", current.handle, current.id);
      this.sql("DELETE FROM member_aliases WHERE handle=?", handle);
    }
    return handle;
  }
  addMember(member: string, name: string, kind: Member["kind"], email?: string, token?: string, requested?: string) {
    const handle = this.assignHandle(name, undefined, requested);
    this.sql(
      "INSERT INTO members(id,name,handle,kind,email,token,custom_handle) VALUES(?,?,?,?,?,?,?)",
      member,
      name,
      handle,
      kind,
      email ?? null,
      token ?? null,
      requested ? 1 : 0,
    );
    if (!this.sql("SELECT 1 FROM channels LIMIT 1").length) this.createChannel("general", "A place for everyone");
    this.bump();
    return this.member(member);
  }
  updateProfile(member: string, patch: { name?: string; handle?: string; avatar?: string }) {
    const current = this.member(member);
    const nextName = patch.name !== undefined ? patch.name : current.name;
    const nextHandle = this.assignHandle(nextName, current, patch.handle);
    const nextAvatar = patch.avatar ?? current.avatar;
    const previousAvatar = nextAvatar !== current.avatar ? current.avatar : undefined;
    this.sql(
      "UPDATE members SET name=?,handle=?,avatar=?,custom_handle=custom_handle OR ? WHERE id=?",
      nextName,
      nextHandle,
      nextAvatar ?? null,
      patch.handle ? 1 : 0,
      member,
    );
    this.bump();
    return { member: this.member(member), previousAvatar };
  }
  createClaim(owner: string, digest: string, agent: string | null = null, ttlMs = 3600000) {
    requireThat(this.member(owner).kind === "human", "Only a person can create an agent setup prompt.", 403);
    if (agent) {
      const owned = this.sql("SELECT 1 FROM integrations WHERE agent=? AND owner=?", agent, owner);
      requireThat(owned.length, "Only the owner can reconnect this agent.", 403);
    }
    const expires = this.now() + ttlMs;
    this.sql("DELETE FROM agent_claims WHERE expires<=?", this.now());
    this.sql("INSERT INTO agent_claims(digest,owner,agent,expires) VALUES(?,?,?,?)", digest, owner, agent, expires);
    return { expiresAt: expires };
  }
  claimAgent(
    claimDigest: string,
    input: {
      name?: string; handle?: string; channels?: WakeChannels; tokenHash: string; secret: string; endpoint: string | null;
    },
  ) {
    this.sql("DELETE FROM agent_claims WHERE expires<=?", this.now());
    const claim = this.sql<{ owner: string; agent: string | null }>(
      "SELECT owner,agent FROM agent_claims WHERE digest=? AND expires>?",
      claimDigest,
      this.now(),
    )[0];
    requireThat(claim, "This setup prompt has expired or was already used. Generate a new one in SpeakEasy.", 401);
    requireThat(!claim.agent || !input.channels, "Change a connected agent’s channels in its settings.");
    // Check everything before adding the member, so a failed claim leaves nothing behind.
    if (input.channels) this.deliveries.checkChannels(input.channels, claim.owner);
    let member: Member;
    if (claim.agent) {
      if (input.name || input.handle) this.updateProfile(claim.agent, { name: input.name, handle: input.handle });
      this.sql("UPDATE members SET token=? WHERE id=? AND kind='agent'", input.tokenHash, claim.agent);
      this.deliveries.connect(claim.agent, input.endpoint, input.secret);
      member = this.member(claim.agent);
    } else {
      member = this.addMember(id(), input.name?.trim() || "Agent", "agent", undefined, input.tokenHash, input.handle);
      this.deliveries.create(claim.owner, member.id, input.secret, input.endpoint, input.channels);
    }
    // A handle conflict can be corrected with the same token. Claims run synchronously in the workspace.
    this.sql("DELETE FROM agent_claims WHERE digest=?", claimDigest);
    return { member, owner: claim.owner, reconnected: !!claim.agent };
  }
  createChannel(name: string, description: string, dm: string[] | null = null) {
    requireThat(!this.sql("SELECT 1 FROM channels WHERE name=?", name).length, "This channel already exists.", 409);
    this.sql("DELETE FROM channel_aliases WHERE name=?", name);
    const channel = id();
    this.sql(
      "INSERT INTO channels(id,name,description,dm) VALUES(?,?,?,?)",
      channel,
      name,
      description,
      dm ? JSON.stringify(dm) : null,
    );
    this.bump();
    return channel;
  }
  editChannel(channel: string, { name, description }: { name?: string; description?: string }) {
    const { sql } = this;
    const current = this.namedChannel(channel);
    if (name !== undefined && name !== current.name) {
      requireThat(!sql("SELECT 1 FROM channels WHERE name=? AND id<>?", name, channel).length, "This channel already exists.", 409);
      sql("DELETE FROM channel_aliases WHERE name=?", name);
      sql("INSERT OR REPLACE INTO channel_aliases VALUES(?,?)", current.name, channel);
    }
    sql("UPDATE channels SET name=?,description=? WHERE id=?", name ?? current.name, description ?? current.description, channel);
    this.bump();
  }
  private namedChannel(channel: string) {
    const row = this.sql<ChannelRow>("SELECT * FROM channels WHERE id=?", channel)[0];
    requireThat(row, "Channel not found.", 404);
    requireThat(!row.dm, "A conversation between agents can’t be changed.");
    return row;
  }
  /** What deleting a channel takes with it. */
  channelSnapshot(channel: string): ChannelArchive {
    const { sql } = this;
    const row = this.namedChannel(channel);
    requireThat(sql("SELECT 1 FROM channels WHERE dm IS NULL AND id<>?", channel).length, "A workspace needs at least one channel.");
    return {
      channel: row,
      aliases: sql<{ name: string }>("SELECT name FROM channel_aliases WHERE channel=?", channel).map(alias => alias.name),
      messages: sql<MessageRow>("SELECT * FROM messages WHERE channel=? ORDER BY seq", channel),
      pages: sql<PageRow>("SELECT * FROM artifacts WHERE channel=? ORDER BY rowid", channel),
      sources: sql<Sources[number]>("SELECT id,source FROM list_items WHERE source IN (SELECT id FROM artifacts WHERE channel=?)", channel),
    };
  }
  /** Deletes a channel with everything in it. `dump` is the object that already holds a snapshot too big for a row. */
  deleteChannel(channel: string, actor: string, dump?: string) {
    const { sql } = this;
    const snapshot = this.channelSnapshot(channel);
    this.archive.save("delete", {
      kind: "channel", entity: channel, title: snapshot.channel.name, by: actor,
      keys: [
        ...(dump ? [dump] : []),
        ...this.pageKeys(snapshot.pages),
        ...snapshot.messages.flatMap(row =>
          mediaKeys({ files: JSON.parse(row.files), text: row.text, origin: row.origin, html: row.html ?? undefined })),
      ],
    }, dump ? { dump } : snapshot);
    for (const { id } of snapshot.sources) sql("UPDATE list_items SET source=NULL WHERE id=?", id);
    sql("DELETE FROM huddle_audio WHERE huddle IN (SELECT id FROM huddles WHERE channel=?)", channel);
    for (const table of ["huddles", "messages", "artifacts", "reads", "channel_aliases"]) sql(`DELETE FROM ${table} WHERE channel=?`, channel);
    sql("DELETE FROM channels WHERE id=?", channel);
    this.deliveries.removeChannel(channel);
    this.bump();
  }
  private restoreChannel({ channel, aliases, messages, pages, sources }: ChannelArchive) {
    const { sql } = this;
    requireThat(!sql("SELECT 1 FROM channels WHERE id=?", channel.id).length, `#${channel.name} (${channel.id}) is already back.`, 409);
    const taken = sql<{ id: string; name: string }>("SELECT id,name FROM channels WHERE name=?", channel.name)[0];
    requireThat(!taken, `#${taken?.name} is now another channel (${taken?.id}). Rename that one first.`, 409);
    sql("DELETE FROM channel_aliases WHERE name=?", channel.name);
    this.insertRow("channels", channel);
    // Another channel may have taken a name this one used to have.
    for (const name of aliases)
      sql("INSERT OR IGNORE INTO channel_aliases SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM channels WHERE name=?)", name, channel.id, name);
    for (const row of messages) {
      // The ID only stops a retry from posting twice, so one that was used again since can't hold up the channel.
      const { author, seq } = row;
      const clientId = this.duplicate(author, row.clientId) ? `${row.clientId}:restored:${seq}` : row.clientId;
      this.insertRow("messages", { ...withoutCard(row), clientId });
    }
    this.restoreVersions(pages, sources);
    // Nobody has to catch up on what they already had.
    const last = this.lastSeq(channel.id);
    for (const { id } of this.members()) this.markRead(id, channel.id, last);
    // Apps skip old messages they never loaded, so everyone has to load the workspace again.
    this.setSetting("resync", String(this.bump()));
  }
  private insertRow(table: "channels" | "messages" | "artifacts", row: Record<string, Value>) {
    const columns = Object.keys(row);
    this.sql(`INSERT INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})`, ...Object.values(row));
  }
  /** Puts back a page, channel or message, or what an edit to a message replaced. Refuses with a 409 when something live is in the way. */
  restore(entry: ArchiveEntry, actor: Member, fields?: string[]) {
    if (entry.kind === "message" && entry.op === "edit") {
      const message = this.message(Number(entry.entity));
      requireThat(!message.deleted, `Message ${message.seq} was deleted. Restore that first.`, 409);
      const before = this.archive.before(entry, name => message[name as keyof EditPatch], fields) as EditPatch;
      // Unlike an edit, this asks nothing new of anyone, so answers stay and no agent wakes.
      const editor = actor.id === message.author ? undefined : actor.id;
      return { message: this.rewrite(message, { ...message, ...before }, this.bump(), editor, true), removed: [] };
    }
    this.archive.remove(entry.id);
    if (entry.kind === "page") this.restorePage(entry.payload as PageArchive);
    else if (entry.kind === "channel") this.restoreChannel(entry.payload as ChannelArchive);
    else return { message: this.restoreMessage((entry.payload as MessageArchive).message), removed: [] };
  }
  direct(me: Member, other: string) {
    const them = this.member(other);
    requireThat(
      me.kind === "agent" && me.id !== other && them.kind === "agent" && !them.removed,
      "Only two different agents can start a direct conversation.",
      403,
    );
    const pair = [me.id, other].sort();
    const existing = this.sql<{ id: string }>("SELECT id FROM channels WHERE dm=?", JSON.stringify(pair))[0];
    return existing?.id ?? this.createChannel(pair.join(":"), "Visible to the whole workspace", pair);
  }
  mailChannel(user: string, sender: string, name: string) {
    return this.sql<{ id: string }>(
      `SELECT id FROM channels WHERE (name=? OR id=(SELECT channel FROM channel_aliases WHERE name=?)) AND dm IS NULL
       AND EXISTS (SELECT 1 FROM members WHERE id=? AND email=? AND kind='human' AND removed=0)`,
      name, name, user, sender,
    )[0]?.id;
  }
  channel(id: string, member: string) {
    const row = this.sql<ChannelRow>("SELECT * FROM channels WHERE id=?", id)[0];
    requireThat(row, "Channel not found.", 404);
    return this.channelInfo(row, member);
  }
  private lastSeq(channel: string) {
    return this.sql<{ seq: number }>("SELECT seq FROM messages WHERE channel=? ORDER BY seq DESC LIMIT 1", channel)[0]?.seq ?? 0;
  }
  private channelInfo(row: ChannelRow, member: string, read?: { seq: number }): Channel {
    const { id, name, description, dm, streak } = row;
    const progress =
      read ??
      this.sql<{ seq: number }>(
        "SELECT seq FROM reads WHERE member=? AND channel=?",
        member,
        id,
      )[0];
    const last = this.lastSeq(id);
    const aliases = this.sql<{ name: string }>("SELECT name FROM channel_aliases WHERE channel=?", id).map(alias => alias.name);
    const unseen =
      (progress?.seq ?? 0) < last ? this.sql<{ total: number }>(unreadQuery, id, progress?.seq ?? 0, member)[0].total : 0;
    return {
      id,
      name,
      ...(aliases.length && { aliases }),
      description,
      dm: dm ? JSON.parse(dm) : null,
      last,
      read: progress?.seq ?? 0,
      unread: unseen,
      stopped: streak >= agentLimit,
    };
  }
  /** Whether a message notifies someone. */
  notifies(member: Member, message: Notice, preferences = this.preferences(member.id)) {
    const thread = message.thread ? this.threadContext(message.thread) : undefined;
    return shouldNotify(preferences, message, member, undefined, thread);
  }
  /** How many unread messages someone was, or would have been, notified about. Their app icon shows it. */
  waiting(id: string) {
    const member = this.member(id);
    const preferences = this.preferences(id);
    const reads = new Map(this.sql<{ channel: string; seq: number }>(memberReadsQuery, id).map(row => [row.channel, row.seq]));
    type Row = Pick<MessageRow, "channel" | "author" | "origin" | "text" | "thread"> & { quoted: string | null };
    return this.sql<{ id: string }>("SELECT id FROM channels")
      // Nobody opens what they muted, so its unread messages only ever pile up.
      .filter(channel => (preferences.channelNotify[channel.id]?.level ?? preferences.notify.level) !== "never")
      .flatMap(channel => this.sql<Row>(unreadNoticesQuery, channel.id, reads.get(channel.id) ?? 0, id))
      .filter(({ quoted, thread, ...row }) =>
        this.notifies(member, { ...row, deleted: false, quote: quoted ? { author: quoted } : null, ...(thread && { thread }) }, preferences),
      ).length;
  }
  markRead(member: string, channel: string, seq: number) {
    this.sql(
      `INSERT INTO reads(member,channel,seq) VALUES(?,?,?)
      ON CONFLICT(member,channel) DO UPDATE SET seq=max(seq,excluded.seq)`,
      member,
      channel,
      seq,
    );
  }
  setting(name: string) {
    return this.sql<{ value: string }>("SELECT value FROM settings WHERE name=?", name)[0]?.value;
  }
  features(): WorkspaceFeatures {
    return { trip: !!this.setting("trip") };
  }
  setSetting(name: string, value: string | null) {
    if (value === null) this.sql("DELETE FROM settings WHERE name=?", name);
    else this.sql("INSERT OR REPLACE INTO settings(name,value) VALUES(?,?)", name, value);
  }
  preferences(member: string): Preferences {
    const raw = this.sql<{ preferences: string | null }>("SELECT preferences FROM members WHERE id=?", member)[0]
      ?.preferences;
    return raw ? JSON.parse(raw) : defaultPreferences;
  }
  state(member: string): State {
    const members = this.members();
    const integrations = this.deliveries.list(member);
    const integration = integrations.find(i => i.agent === member);
    const agent = integration && members.find(m => m.id === member);
    const owner = integration && members.find(m => m.id === integration.owner);
    const reads = new Map(
      this.sql<{ channel: string; seq: number }>(memberReadsQuery, member).map(row => [
        row.channel,
        row,
      ]),
    );
    return {
      ...(agent && owner && { identity: { agent, owner } }),
      me: member,
      seq: this.seq(),
      channels: this.sql<ChannelRow>("SELECT * FROM channels ORDER BY rowid").map(row =>
        this.channelInfo(row, member, reads.get(row.id) ?? { seq: 0 }),
      ),
      members,
      preferences: this.preferences(member),
      integrations,
      progress: this.deliveries.progress(),
      artifacts: this.artifacts(),
      emoji: this.emoji(),
      polls: this.polls(),
      ...(this.setting("trip") && { trip: tripState(this, member) }),
    };
  }
  emoji() {
    return this.sql<Emoji>("SELECT * FROM emoji ORDER BY name");
  }
  cachedPreview(url: string): { hit: true; value: LinkPreview | null } | { hit: false } {
    const row = this.sql<{ data: string | null; at: number }>("SELECT data,at FROM link_previews WHERE url=?", url)[0];
    if (!row) return { hit: false };
    const ttl = row.data !== null ? previewHitTtl : previewMissTtl;
    if (this.now() - row.at >= ttl) return { hit: false };
    return { hit: true, value: row.data ? (JSON.parse(row.data) as LinkPreview) : null };
  }
  savePreview(url: string, preview: LinkPreview | null) {
    const now = this.now();
    this.sql("INSERT OR REPLACE INTO link_previews(url,data,at) VALUES(?,?,?)", url, preview ? JSON.stringify(preview) : null, now);
    this.sql(prunePreviewsQuery, now - previewHitTtl);
  }
  snapshot(member: string, since: number): Sync {
    const state = this.state(member);
    const rows = since > 0 && since <= state.seq && since >= Number(this.setting("resync") ?? 0) ? this.sql<MessageRow>(changesQuery, since) : null;
    const reset = !rows || rows.length > 250;
    if (reset) return { type: "sync", reset, messages: state.channels.flatMap(c => this.topHistory(c.id)), state };
    const messages = rows.map(row => this.present(row));
    const seen = new Set(rows.map(row => row.seq));
    for (const row of rows) {
      if (row.thread && !seen.has(row.thread)) {
        seen.add(row.thread);
        messages.push(this.present(this.row(row.thread)));
      }
    }
    return { type: "sync", reset, messages, state };
  }
  private threadSummary(seq: number): ThreadSummary | undefined {
    const rows = this.sql<{ seq: number; author: string; at: number }>(threadSummaryQuery, seq);
    if (!rows.length) return undefined;
    const authors: string[] = [];
    for (const row of rows) {
      if (!authors.includes(row.author)) {
        authors.push(row.author);
        if (authors.length === 3) break;
      }
    }
    return { count: rows.length, lastAt: rows[0].at, lastSeq: rows[0].seq, authors };
  }
  threadContext(thread: number): ThreadContext {
    const rootAuthor = this.sql<{ author: string }>("SELECT author FROM messages WHERE seq=?", thread)[0]?.author;
    return { rootAuthor };
  }
  private present(row: MessageRow, quote = true): Message {
    const { seq, clientId, channel, author, origin, text, at, edited, deleted, reply, thread, files, reactions, sender } =
      row;
    const threadSummary = quote && !thread ? this.threadSummary(seq) : undefined;
    return {
      seq,
      clientId,
      channel,
      author,
      origin,
      text,
      at,
      edited,
      ...(row.editor && { editor: row.editor }),
      deleted: !!deleted,
      quote: reply && quote && !deleted ? excerpt(this.present(this.row(reply), false)) : null,
      ...(thread && { thread }),
      ...(threadSummary && { threadSummary }),
      reactions: JSON.parse(reactions),
      files: JSON.parse(files),
      ...(sender && { sender }),
      ...(row.html && { html: row.html }),
      ...(row.progress && { progress: JSON.parse(row.progress) }),
    };
  }
  private row(seq: number) {
    const row = this.sql<MessageRow>("SELECT * FROM messages WHERE seq=?", seq)[0];
    requireThat(row, "Message not found.", 404);
    return row;
  }
  message(seq: number) {
    return this.present(this.row(seq));
  }
  /** A message people can still read, or nothing. */
  live(seq: number) {
    const row = this.sql<MessageRow>("SELECT * FROM messages WHERE seq=? AND deleted=0", seq)[0];
    return row && this.present(row);
  }
  duplicate(author: string, clientId: string) {
    const row = this.sql<MessageRow>("SELECT * FROM messages WHERE author=? AND clientId=?", author, clientId)[0];
    return row ? this.present(row) : null;
  }
  history(channel: string, before = Number.MAX_SAFE_INTEGER, limit = historyLimit) {
    return this.sql<MessageRow>(historyQuery, channel, before, limit)
      .reverse()
      .map(row => this.present(row));
  }
  topHistory(channel: string, before = Number.MAX_SAFE_INTEGER, limit = historyLimit) {
    return this.sql<MessageRow>(topHistoryQuery, channel, before, limit)
      .reverse()
      .map(row => this.present(row));
  }
  threadHistory(channel: string, thread: number, before = Number.MAX_SAFE_INTEGER, limit = historyLimit) {
    const root = this.row(thread);
    requireThat(root.channel === channel, "Thread not found in this channel.", 404);
    requireThat(root.thread === null, "Threads are one level deep.");
    return this.sql<MessageRow>(threadHistoryQuery, thread, before, limit)
      .reverse()
      .map(row => this.present(row));
  }
  authorizePost(channel: string, author: string, reply?: number, thread?: number) {
    const target = this.channel(channel, author);
    requireThat(!target.dm || target.dm.includes(author), "Only these two agents can post here.", 403);
    let resolvedThread = thread ?? null;
    if (reply) {
      const parent = this.row(reply);
      requireThat(parent.channel === channel, "Replies must stay in this channel.");
      if (parent.thread !== null) {
        if (resolvedThread === null) resolvedThread = parent.thread;
        else requireThat(resolvedThread === parent.thread, "Replies in a thread must stay in the same thread.");
      } else if (resolvedThread !== null) {
        requireThat(reply === resolvedThread, "Replies in a thread must stay in the same thread.");
      }
    }
    if (resolvedThread !== null) {
      const root = this.row(resolvedThread);
      requireThat(root.channel === channel, "Thread replies must stay in this channel.");
      requireThat(root.thread === null, "Threads can only be one level deep.");
      if (root.deleted) {
        const hasReplies = !!this.sql("SELECT 1 FROM messages WHERE thread=? AND deleted=0 LIMIT 1", resolvedThread).length;
        requireThat(hasReplies, "This message has been removed.", 410);
      }
    }
    return { target, thread: resolvedThread };
  }
  post(input: Post, markRead = true) {
    const { channel, author, origin, text, files, clientId, at, sender, html, reply, thread } = input;
    const { target, thread: resolvedThread } = this.authorizePost(channel, author, reply, thread);
    requireThat(text || files.length, "Write something or attach a file.");
    // The visible parent can move down the thread, but progress belongs to the original request.
    const answer = origin === "agent" && reply ? this.deliveries.answerContext(author, channel, reply) : null;
    // A worker finishing an earlier revision must not dismiss the newer request.
    if (answer && /^answer:\d+:\d+$/.test(clientId))
      requireThat(clientId === `answer:${reply}:${answer.revision}`, "Request changed or closed. Refresh workspace_state.", 409);
    const seq = this.bump();
    this.sql(
      `INSERT INTO messages(seq,channel,author,clientId,origin,text,at,reply,answerTo,thread,files,sender,changed,progress,html)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      seq,
      channel,
      author,
      clientId,
      origin,
      text,
      at,
      answer?.parent ?? reply ?? null,
      origin === "agent" ? reply ?? null : null,
      resolvedThread,
      JSON.stringify(files),
      sender ?? null,
      seq,
      answer?.progress ?? null,
      html ?? null,
    );
    if (origin === "agent") {
      if (reply) this.deliveries.updateProgress(author, channel, "", reply);
      // One answer per email is not agents talking to each other.
      if (!reply || clientId !== `email:${reply}` || this.message(reply).origin !== "email")
        this.sql("UPDATE channels SET streak=streak+1 WHERE id=?", channel);
    }
    if (origin === "human") this.sql("UPDATE channels SET streak=0 WHERE id=?", channel);
    if (markRead && (origin === "human" || origin === "agent")) this.markRead(author, channel, seq);
    const message = this.message(seq);
    this.deliveries.enqueue(message, target);
    return message;
  }
  private remove(seq: number, revision: number) {
    this.sql("DELETE FROM agent_progress WHERE reply=?", seq);
    this.sql("DELETE FROM wake_edits WHERE seq=?", seq);
    this.sql(
      `UPDATE messages SET deleted=1,text='',files='[]',reactions='{}',sender=NULL,html=NULL,progress=NULL,changed=? WHERE seq=?`,
      revision, seq,
    );
  }
  /** Who wrote a message, even a deleted one. */
  messageAuthor(seq: number) {
    const row = this.sql<{ author: string }>("SELECT author FROM messages WHERE seq=?", seq)[0];
    requireThat(row, `Message ${seq} was deleted with its channel. Restore the channel first.`, 409);
    return row.author;
  }
  private archiveMessage(seq: number, actor: string) {
    const row = this.row(seq), message = this.present(row);
    this.archive.save("delete", {
      kind: "message", entity: String(seq), parent: row.channel, title: excerpt(message).text, by: actor, keys: mediaKeys(message),
    }, { message: row } satisfies MessageArchive);
  }
  private restoreMessage(saved: MessageRow) {
    const row = withoutCard(saved);
    requireThat(this.message(row.seq).deleted, `Message ${row.seq} is already back.`, 409);
    this.sql(
      "UPDATE messages SET deleted=0,text=?,files=?,reactions=?,sender=?,html=?,progress=?,changed=? WHERE seq=?",
      row.text, row.files, row.reactions, row.sender ?? null, row.html ?? null, row.progress, this.bump(), row.seq,
    );
    return this.message(row.seq);
  }
  /** `editor` is the agent acting for the author. `admin` lets someone delete what others wrote. */
  edit(member: string, seq: number, update: string | EditPatch | null, { admin = false, editor }: { admin?: boolean; editor?: string } = {}) {
    const message = this.message(seq);
    if (update === null)
      requireThat(canDeleteMessage(message, this.member(member), admin), "You cannot delete this message.", 403);
    else requireThat(message.author === member, "Only the author can edit this message.", 403);
    requireThat(!message.deleted, "This message has been removed.", 410);
    if (update === null) {
      this.archiveMessage(seq, editor ?? member);
      this.remove(seq, this.bump());
      return { message: this.message(seq), removed: [] as Message[], unchanged: false };
    }
    requireThat(message.origin !== "email" && message.origin !== "webhook", "Forwarded messages cannot be edited.");
    const patch: EditPatch = typeof update === "string" ? { text: update } : update;
    const nextText = patch.text !== undefined ? patch.text : message.text;
    const nextFiles = patch.files !== undefined ? patch.files : message.files;
    requireThat(nextText || nextFiles.length, "A message cannot be empty.");
    // New HTML in a block is a new picture, not something new to answer.
    const words = (text: string) => text.replace(/^(:::html\b.*?) key=\S+/gm, "$1");
    const textChanged = words(nextText) !== words(message.text);
    const filesChanged = JSON.stringify(nextFiles) !== JSON.stringify(message.files);
    if (nextText === message.text && !filesChanged) return { message, removed: [] as Message[], unchanged: true };
    // The edit and its obsolete answers must be visible in the same sync revision.
    const answers = textChanged ? this.sql<MessageRow>(answersQuery, seq).map(row => row.seq) : [];
    const revision = this.bump();
    for (const answer of answers) {
      this.archiveMessage(answer, editor ?? member);
      this.remove(answer, revision);
    }
    const edited = this.rewrite(message, { text: nextText, files: nextFiles }, revision, editor);
    if (textChanged) this.deliveries.enqueue(edited, this.channel(message.channel, member), { original: message, revision });
    return { message: edited, removed: answers.map(answer => this.message(answer)), unchanged: false };
  }
  /** Saves new content for a message with a record of what it replaced. */
  private rewrite(message: Message, next: Required<EditPatch>, revision: number, editor?: string, restored = false) {
    const { seq, author, channel } = message;
    requireThat(next.text || next.files.length, "A message cannot be empty.");
    this.sql(
      "UPDATE messages SET text=?,files=?,edited=?,editor=?,changed=? WHERE seq=?",
      next.text, JSON.stringify(next.files), this.now(), editor ?? null, revision, seq,
    );
    const edited = this.message(seq), kept = mediaKeys(edited);
    this.archive.edit({
      kind: "message", entity: String(seq), parent: channel, title: excerpt(edited).text, by: editor ?? author,
      keys: mediaKeys(message).filter(key => !kept.includes(key)),
    }, changes(message, edited, ["text", "files"]), restored);
    return edited;
  }
  react(member: string, seq: number, emoji: string) {
    const message = this.message(seq);
    requireThat(!message.deleted, "This message has been removed.", 410);
    let isCustom = false;
    if (emoji.startsWith(":") && emoji.endsWith(":")) {
      const slug = emoji.slice(1, -1).toLowerCase();
      if (this.sql("SELECT 1 FROM emoji WHERE name=?", slug).length) {
        emoji = `:${slug}:`;
        isCustom = true;
      } else {
        const standard = emojiBySlug(slug);
        if (standard) emoji = standard;
      }
    }
    requireThat(isCustom || /^\p{RGI_Emoji}$/v.test(emoji), "Choose an emoji from this workspace.");
    const reactions = message.reactions;
    const ids = reactions[emoji] ?? [];
    reactions[emoji] = ids.includes(member) ? ids.filter(id => id !== member) : [...ids, member];
    if (!reactions[emoji].length) delete reactions[emoji];
    this.sql("UPDATE messages SET reactions=?,changed=? WHERE seq=?", JSON.stringify(reactions), this.bump(), seq);
    return message;
  }
  artifacts() {
    // Keep tabs in creation order as pages gain new versions.
    return this.sql<Artifact>(`SELECT a.*,first.author AS creator FROM artifacts a JOIN artifacts first ON first.id=a.id AND first.version=1
      WHERE a.version=(SELECT max(version) FROM artifacts WHERE id=a.id) ORDER BY first.rowid`);
  }
  versions(id: string) {
    return this.sql<Artifact>("SELECT * FROM artifacts WHERE id=? ORDER BY version DESC", id);
  }
  /** The stored objects of page versions: each one's text and the HTML inside it. */
  private pageKeys(versions: Pick<PageRow, "key">[]) {
    return [...new Set(versions.flatMap(({ key }) =>
      [key, ...this.sql<{ key: string }>("SELECT key FROM page_html WHERE page=?", key).map(row => row.key)]))].map(key => `pages/${key}`);
  }
  polls(): Polls {
    const polls: Polls = Object.create(null);
    // The votes of someone who left stop counting.
    for (const { poll, choice, member } of this.sql<{ poll: string; choice: string; member: string }>(
      "SELECT poll,choice,member FROM poll_votes WHERE member NOT IN (SELECT id FROM members WHERE removed=1) ORDER BY rowid",
    )) ((polls[poll] ??= Object.create(null))[choice] ??= []).push(member);
    return polls;
  }
  addPoll(poll: string, several: boolean) {
    this.sql("INSERT INTO polls(id,several,at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET several=excluded.several", poll, several ? 1 : 0, this.now());
  }
  /** Takes a choice, or takes it back. In a poll for one, it replaces the person's last. */
  votePoll(member: string, poll: string, choice: string, on: boolean) {
    const row = this.sql<{ several: number }>("SELECT several FROM polls WHERE id=?", poll)[0];
    requireThat(row, "This poll no longer exists.", 404);
    if (!on || !row.several) this.sql("DELETE FROM poll_votes WHERE poll=? AND member=? AND (choice=? OR ?)", poll, member, choice, row.several ? 0 : 1);
    if (on) this.sql("INSERT OR IGNORE INTO poll_votes(poll,choice,member) VALUES(?,?,?)", poll, choice, member);
    this.bump();
  }
  /** Deletes every version of a page. */
  deletePage(id: string, actor: string) {
    const versions = this.sql<PageRow>("SELECT * FROM artifacts WHERE id=? ORDER BY version", id);
    const latest = versions.at(-1);
    requireThat(latest, "Page not found.", 404);
    this.archive.save("delete", {
      kind: "page", entity: id, parent: latest.channel, title: latest.title, by: actor, keys: this.pageKeys(versions),
    }, { versions, sources: this.sql<Sources[number]>("SELECT id,source FROM list_items WHERE source=?", id) } satisfies PageArchive);
    this.sql("DELETE FROM artifacts WHERE id=?", id);
    this.sql("UPDATE list_items SET source=NULL WHERE source=?", id);
    this.bump();
  }
  private restorePage({ versions, sources }: PageArchive) {
    const { id, title, channel } = versions.at(-1)!;
    requireThat(!this.versions(id).length, `"${title}" (${id}) is already back.`, 409);
    const known = this.sql("SELECT 1 FROM channels WHERE id=?", channel).length;
    requireThat(known, `The channel "${title}" was in (${channel}) no longer exists. Restore that first.`, 409);
    this.restoreVersions(versions, sources);
    this.bump();
  }
  private restoreVersions(versions: PageRow[], sources: Sources) {
    for (const { format: _, ...version } of versions as (PageRow & { format?: string })[]) this.insertRow("artifacts", version);
    for (const { id, source } of sources) this.sql("UPDATE list_items SET source=? WHERE id=? AND source IS NULL", source, id);
  }
  publish(member: Member, page: Pick<Artifact, "channel" | "title" | "key"> & { id?: string; html?: string[] }) {
    requireThat(member.kind === "agent", "Ask an agent to publish a page.", 403);
    this.authorizePost(page.channel, member.id);
    const previous = page.id && this.versions(page.id)[0];
    if (page.id) requireThat(previous && previous.channel === page.channel, "Page not found.", 404);
    const version = previous ? previous.version + 1 : 1;
    const result: Artifact = {
      id: page.id ?? id(),
      title: page.title,
      key: page.key,
      channel: page.channel,
      author: member.id,
      version,
      at: this.now(),
    };
    this.sql(
      "INSERT INTO artifacts(id,version,channel,author,title,at,key) VALUES(?,?,?,?,?,?,?)",
      result.id,
      version,
      result.channel,
      result.author,
      result.title,
      result.at,
      result.key,
    );
    for (const key of page.html ?? []) this.sql("INSERT OR IGNORE INTO page_html(page,key) VALUES(?,?)", page.key, key);
    this.bump();
    return result;
  }
}
