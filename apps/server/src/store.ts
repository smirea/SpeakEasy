import {
  agentLimit,
  defaultPreferences,
  excerpt,
  handleFor,
  historyLimit,
  type Artifact,
  type Channel,
  type Emoji,
  type Identity,
  type Member,
  type Message,
  type Preferences,
  type State,
  type Sync,
} from "@repo/shared";
import { id, migrate, requireThat, type SQL } from "./db.ts";
import { Deliveries } from "./wakes.ts";

type ChannelRow = Pick<Channel, "id" | "name" | "description"> & { dm: string | null; streak: number };
type MemberRow = Omit<Member, "avatar" | "aliases"> & { avatar: string | null; aliases: string | null };
const memberQuery = `SELECT id,name,handle,kind,avatar,
  (SELECT group_concat(handle) FROM member_aliases WHERE member=members.id) AS aliases FROM members`;
type MessageRow = Omit<Message, "quote" | "files" | "card" | "reactions" | "deleted"> & {
  reply: number | null;
  files: string;
  card: string | null;
  reactions: string;
  deleted: number;
};
export type Login = { digest: string; expires: number };
export type Post = Omit<Message, "seq" | "quote" | "edited" | "deleted" | "reactions"> & { reply?: number };

export const historyQuery = "SELECT * FROM messages WHERE channel=? AND seq<? ORDER BY seq DESC LIMIT ?";
export const changesQuery = "SELECT * FROM messages WHERE changed>? ORDER BY changed LIMIT 251";
export const unreadQuery =
  "SELECT count(*) AS total FROM messages WHERE channel=? AND seq>? AND author<>? AND deleted=0";

export class Store {
  readonly deliveries: Deliveries;
  constructor(
    readonly sql: SQL,
    readonly now = Date.now,
  ) {
    migrate(sql);
    this.deliveries = new Deliveries(this);
  }
  seq() {
    return this.sql<{ seq: number }>("SELECT seq FROM revision WHERE singleton=1")[0].seq;
  }
  bump() {
    return this.sql<{ seq: number }>("UPDATE revision SET seq=seq+1 WHERE singleton=1 RETURNING seq")[0].seq;
  }
  grant(user: Identity, sessions: Login[]) {
    const { sql } = this;
    const fresh = !sql("SELECT 1 FROM members WHERE id=?", user.id).length;
    if (fresh) this.addMember(user.id, user.name, "human", user.email);
    // Keep existing @handles stable across changes to the shared display name.
    const renamed = !fresh && sql("UPDATE members SET name=?,email=? WHERE id=? AND (name<>? OR email IS NOT ?) RETURNING id",
      user.name, user.email, user.id, user.name, user.email).length > 0;
    if (renamed) this.bump();
    sql("DELETE FROM sessions WHERE expires<=?", this.now());
    for (const login of sessions)
      sql("INSERT OR IGNORE INTO sessions VALUES(?,?,?)", login.digest, user.id, login.expires);
    return fresh || renamed;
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
  private assignHandle(name: string, current?: Member) {
    if (name === current?.name) return current.handle;
    const base = handleFor(name);
    let handle = base;
    const taken = `SELECT 1 FROM members WHERE handle=? AND id IS NOT ?
      UNION ALL SELECT 1 FROM member_aliases WHERE handle=? AND member IS NOT ?`;
    const id = current?.id ?? null;
    for (let n = 2; this.sql(taken, handle, id, handle, id).length; n++) handle = `${base}-${n}`;
    if (current && handle !== current.handle) {
      // A former handle in an old mention or DM bookmark must never point at another agent.
      this.sql("INSERT INTO member_aliases VALUES(?,?)", current.handle, current.id);
      this.sql("DELETE FROM member_aliases WHERE handle=?", handle);
    }
    return handle;
  }
  addMember(member: string, name: string, kind: Member["kind"], email?: string, token?: string) {
    const handle = this.assignHandle(name);
    this.sql(
      "INSERT INTO members(id,name,handle,kind,email,token) VALUES(?,?,?,?,?,?)",
      member,
      name,
      handle,
      kind,
      email ?? null,
      token ?? null,
    );
    if (!this.sql("SELECT 1 FROM channels LIMIT 1").length) this.createChannel("general", "A place for everyone");
    this.bump();
    return this.member(member);
  }
  updateProfile(member: string, patch: { name?: string; avatar?: string }) {
    const current = this.member(member);
    const nextName = patch.name !== undefined ? patch.name : current.name;
    const nextHandle = this.assignHandle(nextName, current);
    const nextAvatar = patch.avatar ?? current.avatar;
    const previousAvatar = nextAvatar !== current.avatar ? current.avatar : undefined;
    this.sql(
      "UPDATE members SET name=?,handle=?,avatar=? WHERE id=?",
      nextName,
      nextHandle,
      nextAvatar ?? null,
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
    input: { name?: string; tokenHash: string; secret: string; endpoint: string | null },
  ) {
    this.sql("DELETE FROM agent_claims WHERE expires<=?", this.now());
    const claim = this.sql<{ owner: string; agent: string | null }>(
      "DELETE FROM agent_claims WHERE digest=? AND expires>? RETURNING owner,agent",
      claimDigest,
      this.now(),
    )[0];
    requireThat(claim, "This setup prompt has expired or was already used. Generate a new one in SpeakEasy.", 401);
    if (claim.agent) {
      const current = this.member(claim.agent);
      const nextName = input.name?.trim() || current.name;
      const nextHandle = this.assignHandle(nextName, current);
      this.sql(
        "UPDATE members SET name=?,handle=?,token=? WHERE id=? AND kind='agent'",
        nextName,
        nextHandle,
        input.tokenHash,
        claim.agent,
      );
      this.deliveries.connect(claim.agent, input.endpoint, input.secret);
      this.bump();
      return { member: this.member(claim.agent), owner: claim.owner, reconnected: true };
    }
    const agentName = input.name?.trim() || "Agent";
    const member = this.addMember(id(), agentName, "agent", undefined, input.tokenHash);
    this.deliveries.create(claim.owner, member.id, input.secret, input.endpoint);
    return { member, owner: claim.owner, reconnected: false };
  }
  activate(owner: string, agent: string, token: string, secret: string) {
    const rows = this.sql(
      `UPDATE members SET token=? WHERE id=? AND kind='agent' AND token IS NULL
      AND EXISTS(SELECT 1 FROM integrations WHERE agent=? AND owner=?) RETURNING id`,
      token,
      agent,
      agent,
      owner,
    );
    requireThat(rows.length, "Only the owner can connect an example agent, once.", 403);
    this.sql("UPDATE integrations SET secret=? WHERE agent=?", secret, agent);
    this.bump();
    return this.member(agent);
  }
  createChannel(name: string, description: string, dm: string[] | null = null) {
    requireThat(!this.sql("SELECT 1 FROM channels WHERE name=?", name).length, "This channel already exists.", 409);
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
  direct(me: Member, other: string) {
    requireThat(
      me.kind === "agent" && me.id !== other && this.member(other).kind === "agent",
      "Only two different agents can start a direct conversation.",
      403,
    );
    const pair = [me.id, other].sort();
    const existing = this.sql<{ id: string }>("SELECT id FROM channels WHERE dm=?", JSON.stringify(pair))[0];
    return existing?.id ?? this.createChannel(pair.join(":"), "Visible to the whole workspace", pair);
  }
  mailChannel(user: string, sender: string, name: string) {
    return this.sql<{ id: string }>(
      `SELECT id FROM channels WHERE name=? AND dm IS NULL
       AND EXISTS (SELECT 1 FROM members WHERE id=? AND email=? AND kind='human')`,
      name, user, sender,
    )[0]?.id;
  }
  channel(id: string, member: string) {
    const row = this.sql<ChannelRow>("SELECT * FROM channels WHERE id=?", id)[0];
    requireThat(row, "Channel not found.", 404);
    return this.channelInfo(row, member);
  }
  private channelInfo(row: ChannelRow, member: string): Channel {
    const { id, name, description, dm, streak } = row;
    const read = this.sql<{ seq: number; participated: number }>(
      "SELECT * FROM reads WHERE member=? AND channel=?",
      member,
      id,
    )[0];
    const last =
      this.sql<{ seq: number }>("SELECT seq FROM messages WHERE channel=? ORDER BY seq DESC LIMIT 1", id)[0]?.seq ?? 0;
    const unseen =
      (read?.seq ?? 0) < last ? this.sql<{ total: number }>(unreadQuery, id, read?.seq ?? 0, member)[0].total : 0;
    return {
      id,
      name,
      description,
      dm: dm ? JSON.parse(dm) : null,
      last,
      read: read?.seq ?? 0,
      participated: !!read?.participated,
      unread: unseen,
      stopped: streak >= agentLimit,
    };
  }
  markRead(member: string, channel: string, seq: number, posted = false) {
    this.sql(
      `INSERT INTO reads(member,channel,seq,participated) VALUES(?,?,?,?)
      ON CONFLICT(member,channel) DO UPDATE SET seq=max(seq,excluded.seq), participated=max(participated,excluded.participated)`,
      member,
      channel,
      seq,
      +posted,
    );
  }
  preferences(member: string): Preferences {
    const raw = this.sql<{ preferences: string | null }>("SELECT preferences FROM members WHERE id=?", member)[0]
      ?.preferences;
    return raw ? JSON.parse(raw) : defaultPreferences;
  }
  state(member: string): State {
    return {
      me: member,
      seq: this.seq(),
      channels: this.sql<ChannelRow>("SELECT * FROM channels ORDER BY rowid").map(row => this.channelInfo(row, member)),
      members: this.members(),
      preferences: this.preferences(member),
      integrations: this.deliveries.list(member),
      progress: this.deliveries.progress(),
      artifacts: this.artifacts(),
      emoji: this.sql<Emoji>("SELECT * FROM emoji ORDER BY name"),
    };
  }
  snapshot(member: string, since: number): Sync {
    const state = this.state(member);
    const rows = since > 0 && since <= state.seq ? this.sql<MessageRow>(changesQuery, since) : null;
    const reset = !rows || rows.length > 250;
    const messages = reset ? state.channels.flatMap(c => this.history(c.id)) : rows.map(row => this.present(row));
    return { type: "sync", reset, messages, state };
  }
  private present(row: MessageRow, quote = true): Message {
    const { seq, clientId, channel, author, origin, text, at, edited, deleted, reply, files, card, reactions, sender } =
      row;
    return {
      seq,
      clientId,
      channel,
      author,
      origin,
      text,
      at,
      edited,
      deleted: !!deleted,
      quote: reply && quote && !deleted ? excerpt(this.present(this.row(reply), false)) : null,
      reactions: JSON.parse(reactions),
      files: JSON.parse(files),
      card: card ? JSON.parse(card) : null,
      ...(sender && { sender }),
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
  duplicate(author: string, clientId: string) {
    const row = this.sql<MessageRow>("SELECT * FROM messages WHERE author=? AND clientId=?", author, clientId)[0];
    return row ? this.present(row) : null;
  }
  history(channel: string, before = Number.MAX_SAFE_INTEGER, limit = historyLimit) {
    return this.sql<MessageRow>(historyQuery, channel, before, limit)
      .reverse()
      .map(row => this.present(row));
  }
  authorizePost(channel: string, author: string, reply?: number) {
    const target = this.channel(channel, author);
    requireThat(!target.dm || target.dm.includes(author), "Only these two agents can post here.", 403);
    if (reply) requireThat(this.row(reply).channel === channel, "Replies must stay in this channel.");
    return target;
  }
  post(input: Post, markRead = true) {
    const { channel, author, origin, text, files, card, clientId, at, sender, reply } = input;
    const target = this.authorizePost(channel, author, reply);
    requireThat(text || files.length || card, "Write something or attach a file.");
    const seq = this.bump();
    this.sql(
      `INSERT INTO messages(seq,channel,author,clientId,origin,text,at,reply,files,card,sender,changed)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      seq,
      channel,
      author,
      clientId,
      origin,
      text,
      at,
      reply ?? null,
      JSON.stringify(files),
      card ? JSON.stringify(card) : null,
      sender ?? null,
      seq,
    );
    if (origin === "agent") this.sql("UPDATE channels SET streak=streak+1 WHERE id=?", channel);
    if (origin === "human") this.sql("UPDATE channels SET streak=0 WHERE id=?", channel);
    if (markRead && (origin === "human" || origin === "agent")) this.markRead(author, channel, seq, true);
    const message = this.message(seq);
    this.deliveries.enqueue(message, target);
    return message;
  }
  edit(member: string, seq: number, text: string | null) {
    const message = this.message(seq);
    requireThat(message.author === member, "Only the author can change this message.", 403);
    requireThat(!message.deleted, "This message has been removed.", 410);
    if (text === null) {
      this.sql("DELETE FROM agent_progress WHERE reply=?", seq);
      this.sql(
        `UPDATE messages SET deleted=1,text='',files='[]',card=NULL,reactions='{}',sender=NULL,changed=? WHERE seq=?`,
        this.bump(),
        seq,
      );
    } else {
      requireThat(message.origin !== "email" && message.origin !== "webhook", "Forwarded messages cannot be edited.");
      requireThat(text || message.files.length || message.card, "A message cannot be empty.");
      this.sql("UPDATE messages SET text=?,edited=?,changed=? WHERE seq=?", text, this.now(), this.bump(), seq);
    }
    return this.message(seq);
  }
  react(member: string, seq: number, emoji: string) {
    const message = this.message(seq);
    requireThat(!message.deleted, "This message has been removed.", 410);
    requireThat(
      /^\p{RGI_Emoji}$/v.test(emoji) ||
        (emoji.startsWith(":") &&
          emoji.endsWith(":") &&
          this.sql("SELECT 1 FROM emoji WHERE name=?", emoji.slice(1, -1)).length),
      "Choose an emoji from this workspace.",
    );
    const reactions = message.reactions;
    const ids = reactions[emoji] ?? [];
    reactions[emoji] = ids.includes(member) ? ids.filter(id => id !== member) : [...ids, member];
    if (!reactions[emoji].length) delete reactions[emoji];
    this.sql("UPDATE messages SET reactions=?,changed=? WHERE seq=?", JSON.stringify(reactions), this.bump(), seq);
    return message;
  }
  artifacts() {
    // Keep tabs in creation order as pages gain new versions.
    return this.sql<Artifact>(`SELECT a.* FROM artifacts a JOIN artifacts first ON first.id=a.id AND first.version=1
      WHERE a.version=(SELECT max(version) FROM artifacts WHERE id=a.id) ORDER BY first.rowid`);
  }
  versions(id: string) {
    return this.sql<Artifact>("SELECT * FROM artifacts WHERE id=? ORDER BY version DESC", id);
  }
  publish(member: Member, page: Pick<Artifact, "channel" | "title" | "format" | "key"> & { id?: string }) {
    requireThat(member.kind === "agent", "Ask an agent to publish a page.", 403);
    this.authorizePost(page.channel, member.id);
    const previous = page.id && this.versions(page.id)[0];
    if (page.id) requireThat(previous && previous.channel === page.channel, "Page not found.", 404);
    const version = previous ? previous.version + 1 : 1;
    const result: Artifact = {
      id: page.id ?? id(),
      title: page.title,
      format: page.format,
      key: page.key,
      channel: page.channel,
      author: member.id,
      version,
      at: this.now(),
    };
    this.sql(
      "INSERT INTO artifacts(id,version,channel,author,title,format,at,key) VALUES(?,?,?,?,?,?,?,?)",
      result.id,
      version,
      result.channel,
      result.author,
      result.title,
      result.format,
      result.at,
      result.key,
    );
    this.bump();
    return result;
  }
}
