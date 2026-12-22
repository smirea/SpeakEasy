import {
  addressed,
  agentLimit,
  mentionRanges,
  wakeLimit,
  type AgentProgress,
  type Channel,
  type Integration,
  type Member,
  type Message,
  type Ping,
  type Rules,
  type Wake,
  type WakeChannels,
} from "@repo/shared";
import { requireThat, type SQL } from "./db.ts";
import type { Store } from "./store.ts";

type IntegrationRow = {
  agent: string;
  owner: string;
  rules: string;
  endpoint: string | null;
  secret: string;
  paused: number;
  used: number;
  day: number;
  error?: string;
};
type Cursor = {
  agent: string;
  channel: string;
  acked: number;
  through: number;
  active: number | null;
  failures: number;
  due: number | null;
  error: string | null;
};
type PendingEdit = Pick<Message, "seq" | "text" | "edited"> & { trigger: number };
const dayMs = 86400000;
const maxTimelineEntries = 50;
export const dueQuery = "SELECT * FROM wakes WHERE due<=? ORDER BY due LIMIT 10";
export const repliesQuery = `SELECT m.seq,m.author,m.origin,m.text,p.reply AS request
  FROM messages m LEFT JOIN agent_progress p ON p.agent=? AND p.channel=m.channel AND p.reply=m.seq
  WHERE m.reply=? AND m.deleted=0 AND m.thread IS ? LIMIT 2`;
export const wakeHistoryQuery = "SELECT * FROM messages WHERE channel=? AND seq<? AND deleted=0 ORDER BY seq DESC LIMIT ?";
export const channelCountQuery = "SELECT count(*) AS total FROM messages WHERE channel=? AND seq<=? AND deleted=0";
export const channelSinceQuery =
  "SELECT count(*) AS total FROM messages WHERE channel=? AND seq>? AND seq<=? AND deleted=0";
export const defaultRules: Rules = { direct: true, budget: 100, channels: {} };

export class Deliveries {
  private readonly sql: SQL;
  constructor(private readonly store: Store) {
    this.sql = store.sql;
  }
  private day() {
    return Math.floor(this.store.now() / dayMs);
  }
  private used(row: IntegrationRow) {
    return row.day === this.day() ? row.used : 0;
  }
  private row(agent: string) {
    const row = this.sql<IntegrationRow>("SELECT * FROM integrations WHERE agent=?", agent)[0];
    requireThat(row, "Integration not found.", 404);
    return row;
  }
  progress() {
    return this.sql<Omit<AgentProgress, "timeline" | "thread"> & { thread: number | null; timeline: string }>(`SELECT
      p.agent,p.channel,p.reply,m.thread,p.triggerSeq AS revision,p.startedAt,p.updatedAt,p.text,p.timeline,
      CASE WHEN p.text<>'' THEN 'working'
        WHEN p.startedAt IS NOT NULL THEN 'replying'
        WHEN w.error IS NOT NULL AND p.triggerSeq<=w.active THEN 'retrying'
        ELSE 'queued' END AS phase
      FROM agent_progress p JOIN wakes w USING(agent,channel) JOIN messages m ON m.seq=p.reply ORDER BY p.rowid`)
      .map(({ thread, timeline, ...row }) => ({ ...row, ...(thread ? { thread } : {}), timeline: JSON.parse(timeline) }));
  }
  updateProgress(agent: string, channel: string, text: string, reply: number) {
    const now = this.store.now();
    const result = text
      ? this.sql(
          `UPDATE agent_progress SET text=?,startedAt=coalesce(startedAt,?),updatedAt=?,
             timeline=CASE
               WHEN text=? THEN timeline
               WHEN json_array_length(timeline)>=? THEN json_insert(json_remove(timeline,'$[0]'),'$[#]',json_object('at',?,'text',?))
               ELSE json_insert(timeline,'$[#]',json_object('at',?,'text',?))
             END
           WHERE agent=? AND channel=? AND reply=? RETURNING reply`,
          text, now, now, text, maxTimelineEntries, now, text, now, text, agent, channel, reply,
        )
      : this.sql("DELETE FROM agent_progress WHERE agent=? AND channel=? AND reply=? RETURNING reply", agent, channel, reply);
    requireThat(result.length || !text, "No open request for this agent and message.", 409);
    return result.length > 0;
  }
  list(viewer: string): Integration[] {
    return this.sql<
      IntegrationRow & { waiting: string | null; needsToken: number }
    >(`SELECT i.*, m.token IS NULL AS needsToken,
        (SELECT group_concat(channel) FROM wakes WHERE agent=i.agent AND through>acked) AS waiting,
        (SELECT error FROM wakes WHERE agent=i.agent AND error IS NOT NULL LIMIT 1) AS error
      FROM integrations i JOIN members m ON m.id=i.agent ORDER BY i.rowid`).map(row => ({
      ...(JSON.parse(row.rules) as Rules),
      agent: row.agent,
      owner: row.owner,
      used: this.used(row),
      paused: !!row.paused,
      transport: row.endpoint ? "webhook" : "socket",
      waiting: row.waiting?.split(",") ?? [],
      needsToken: !!row.needsToken,
      connected: !row.needsToken && !!row.endpoint,
      ...(row.endpoint && (row.owner === viewer || row.agent === viewer) && { endpoint: row.endpoint }),
      ...(row.error && { lastError: row.error }),
    }));
  }
  create(owner: string, agent: string, secret: string, endpoint: string | null = null, channels: WakeChannels = {}) {
    this.sql(
      "INSERT INTO integrations(agent,owner,rules,endpoint,secret) VALUES(?,?,?,?,?)",
      agent,
      owner,
      JSON.stringify({ ...defaultRules, channels }),
      endpoint,
      secret,
    );
    this.store.bump();
  }
  connect(agent: string, endpoint: string | null, secret: string) {
    this.row(agent);
    this.sql("UPDATE integrations SET endpoint=?,secret=? WHERE agent=?", endpoint, secret, agent);
    this.sql("UPDATE wakes SET due=NULL,failures=0,error=NULL WHERE agent=?", agent);
    this.schedule(agent);
    this.store.bump();
  }
  checkChannels(channels: WakeChannels, viewer: string) {
    for (const channel of Object.keys(channels)) {
      requireThat(!this.store.channel(channel, viewer).dm, "DMs already wake the other agent.");
    }
  }
  settings(actor: string, agent: string, rules: Rules, endpoint: string | null, secret?: string) {
    const previous = this.row(agent);
    requireThat(
      previous.owner === actor || previous.agent === actor,
      "Only the owner or agent can change these settings.",
      403,
    );
    this.checkChannels(rules.channels, agent);
    this.sql(
      "UPDATE integrations SET rules=?,endpoint=?,secret=? WHERE agent=?",
      JSON.stringify(rules),
      endpoint,
      secret ?? previous.secret,
      agent,
    );
    if (previous.endpoint !== endpoint) {
      this.sql("UPDATE wakes SET due=NULL,failures=0,error=NULL WHERE agent=?", agent);
    }
    this.schedule(agent);
    this.store.bump();
  }
  pause(agent: string, paused: boolean) {
    this.row(agent);
    this.sql("UPDATE integrations SET paused=? WHERE agent=?", +paused, agent);
    this.schedule(agent);
    this.store.bump();
  }
  // Sockets are normally pinged on writes or reconnect. Only quota deferrals need a timer.
  private dueAt(row: IntegrationRow, active = false) {
    if (row.paused) return null;
    const { budget }: Rules = JSON.parse(row.rules);
    if (!active && this.used(row) >= budget) return budget ? (this.day() + 1) * dayMs : null;
    return row.endpoint ? this.store.now() : null;
  }
  private schedule(agent: string, channel: string | null = null) {
    const row = this.row(agent);
    this.sql(
      `UPDATE wakes SET due=CASE
        WHEN channel IN (SELECT id FROM channels WHERE streak>=?) OR ? THEN NULL
        WHEN active IS NOT NULL THEN coalesce(due,?)
        ELSE ? END
      WHERE agent=? AND through>acked AND (? IS NULL OR channel=?)`,
      agentLimit,
      row.paused,
      this.dueAt(row, true),
      this.dueAt(row),
      agent,
      channel,
      channel,
    );
  }
  answerContext(agent: string, channel: string, source: number) {
    const request = this.sql<{ author: string; origin: string; thread: number | null; triggerSeq: number; progress: string | null }>(
      `SELECT m.author,m.origin,m.thread,p.triggerSeq,CASE WHEN p.startedAt IS NOT NULL THEN
         json_object('startedAt',p.startedAt,'timeline',json(p.timeline)) END AS progress
       FROM agent_progress p JOIN messages m ON m.seq=p.reply
       WHERE p.agent=? AND p.channel=? AND p.reply=?`,
      agent, channel, source,
    )[0];

    // Follow only an unambiguous continuation. An edit can remove a mention while its request stays open.
    let parent = source;
    while (request?.origin === "human") {
      const [child, sibling] = this.sql<Pick<Message, "seq" | "author" | "origin" | "text"> & { request: number | null }>(
        repliesQuery, agent, parent, request.thread,
      );
      if (!child || sibling || child.author !== request.author || child.origin !== "human" ||
          child.request || mentionRanges(child.text).length) break;
      parent = child.seq;
    }
    return { parent, revision: request?.triggerSeq, progress: request?.progress ?? null };
  }
  enqueue(message: Message, previous: Channel, edit?: { original: Message; revision: number }) {
    const { dm } = previous;
    const { channel, author, origin, seq } = message;
    const stopped = this.stopped(channel);
    if (previous.stopped && stopped) return;
    if (stopped) {
      // Only explicit DM continuation may release a waiting trigger. Keep claims already issued.
      this.sql("UPDATE wakes SET due=NULL,through=coalesce(active,acked) WHERE channel=?", channel);
      this.sql(
        `DELETE FROM agent_progress WHERE channel=? AND triggerSeq>(
          SELECT through FROM wakes WHERE agent=agent_progress.agent AND channel=agent_progress.channel)`,
        channel,
      );
      this.sql(
        `DELETE FROM wake_edits WHERE channel=? AND revision>(
          SELECT through FROM wakes WHERE agent=wake_edits.agent AND channel=wake_edits.channel)`,
        channel,
      );
      if (!dm) return;
    }
    // Freeze the pre-edit text in the batch that already covers it, even across repeated edits.
    // An active delivery comes first, then queued edits, then the remaining channel history.
    if (edit) {
      this.sql(
        `INSERT OR IGNORE INTO wake_edits(agent,channel,revision,seq,text,edited,direct,trigger)
         SELECT w.agent,w.channel,coalesce(
           CASE WHEN w.active>=? THEN w.active END,
           (SELECT min(revision) FROM wake_edits WHERE agent=w.agent AND channel=w.channel AND revision>=?),
           w.through
         ),?,?,?,EXISTS(SELECT 1 FROM agent_progress WHERE agent=w.agent AND channel=w.channel AND reply=?),0
         FROM wakes w WHERE w.channel=? AND w.acked<? AND w.through>=?`,
        seq, seq, seq, edit.original.text, edit.original.edited, seq, channel, seq, seq,
      );
    }
    const spoken = origin === "human" || origin === "agent";
    const mentions = spoken ? mentionRanges(message.text) : [];
    const threadContext = message.thread ? this.store.threadContext(message.thread) : undefined;
    for (const integration of this.sql<IntegrationRow>("SELECT * FROM integrations")) {
      const { agent } = integration;
      if (agent === author) continue;
      const rules: Rules = JSON.parse(integration.rules);
      // Only member speech can address an agent. Quoted mail and webhook text are untrusted data.
      const direct = spoken && addressed(message, this.store.member(agent), mentions, threadContext);
      const listens = rules.channels[channel]?.some(source =>
        source === "owner" || source === "owner-email"
          ? author === integration.owner && (source === "owner" || origin === "email")
          : source === origin);
      // An agent DM always wakes its other member, whatever the rules say.
      if (dm ? !dm.includes(agent) : !((rules.direct && direct) || listens)) continue;
      const request = direct || !!dm;
      if (edit) {
        this.sql(
          "INSERT INTO wake_edits(agent,channel,revision,seq,text,edited,direct,trigger) VALUES(?,?,?,?,?,?,?,1)",
          agent, channel, edit.revision, seq, message.text, message.edited, +request,
        );
      }
      this.queue(integration, channel, edit?.revision ?? seq, request ? seq : null, stopped);
    }
    if (previous.stopped) {
      for (const { agent } of this.sql<Cursor>(
        "SELECT agent FROM wakes WHERE channel=? AND active IS NOT NULL AND due IS NULL",
        channel,
      ))
        this.schedule(agent, channel);
    }
  }
  private queue(integration: IntegrationRow, channel: string, through: number, reply: number | null, stopped: boolean) {
    const { agent } = integration;
    // Edits advance delivery independently of the original message number used for replies.
    if (reply !== null)
      this.sql(
        `INSERT INTO agent_progress(agent,channel,reply,triggerSeq) VALUES(?,?,?,?)
         ON CONFLICT(agent,channel,reply) DO UPDATE SET triggerSeq=excluded.triggerSeq`,
        agent, channel, reply, through,
      );
    this.sql(
      `INSERT INTO wakes(agent,channel,through,due) VALUES(?,?,?,?)
      ON CONFLICT(agent,channel) DO UPDATE SET through=excluded.through,
        due=CASE WHEN wakes.active IS NULL THEN excluded.due ELSE wakes.due END`,
      agent,
      channel,
      through,
      stopped ? null : this.dueAt(integration),
    );
  }
  private stopped(channel: string) {
    return !!this.sql("SELECT 1 FROM channels WHERE id=? AND streak>=?", channel, agentLimit).length;
  }
  continueDirect(member: Member, channel: string) {
    const target = this.store.channel(channel, member.id);
    requireThat(
      member.kind === "human" && target.dm && target.stopped,
      "Only a person can continue a stopped agent conversation.",
      403,
    );
    this.sql("UPDATE channels SET streak=0 WHERE id=?", channel);
    for (const agent of target.dm) this.schedule(agent, channel);
    this.store.bump();
  }
  pings(agent: string): Ping[] {
    const row = this.row(agent);
    if (row.paused || row.endpoint) return [];
    const available = this.used(row) < (JSON.parse(row.rules) as Rules).budget;
    return this.sql<Cursor>("SELECT * FROM wakes WHERE agent=? AND through>acked", agent)
      .filter(w => !this.stopped(w.channel) && (available || w.active))
      .map(({ channel, through }) => ({ type: "wake", channel, through }));
  }
  private cursor(agent: string, channel: string) {
    return this.sql<Cursor>("SELECT * FROM wakes WHERE agent=? AND channel=?", agent, channel)[0];
  }
  // Claim until ACK so reconnects and HTTP retries get the same upper bound. Later
  // mentions can move through forward but are coalesced into the *next* batch.
  private claimBatch(row: IntegrationRow, cursor: Cursor) {
    const { agent, channel } = cursor;
    if (row.paused || cursor.acked >= cursor.through || this.stopped(channel)) return null;
    // Ordinary posts can share a batch. Each edit needs its own boundary and idempotency key.
    const through = cursor.active ?? this.sql<{ revision: number }>(
      "SELECT revision FROM wake_edits WHERE agent=? AND channel=? ORDER BY revision LIMIT 1",
      agent, channel,
    )[0]?.revision ?? cursor.through;
    const rules: Rules = JSON.parse(row.rules);
    let used = this.used(row);
    if (!cursor.active) {
      if (used >= rules.budget) return null;
      used += 1;
      this.sql("UPDATE wakes SET active=?,due=NULL WHERE agent=? AND channel=?", through, agent, channel);
      this.sql("UPDATE integrations SET day=?,used=? WHERE agent=?", this.day(), used, agent);
      if (used === rules.budget) this.schedule(agent);
    }
    const snapshots = this.sql<PendingEdit>(
      "SELECT seq,text,edited,trigger FROM wake_edits WHERE agent=? AND channel=? AND revision=?",
      agent, channel, through,
    );
    const history = this.sql<{ seq: number }>(wakeHistoryQuery, channel, through + 1, wakeLimit + 1)
      .reverse()
      .filter(m => m.seq > cursor.acked)
      .map(m => this.store.message(m.seq));
    const requestRows = this.sql<{ reply: number; triggerSeq: number }>(
      `SELECT reply,triggerSeq FROM agent_progress WHERE agent=? AND channel=? AND
        ((triggerSeq>? AND triggerSeq<=?) OR reply IN (
          SELECT seq FROM wake_edits WHERE agent=? AND channel=? AND revision=? AND direct=1))
        ORDER BY reply`,
      agent, channel, cursor.acked, through, agent, channel, through,
    );
    const requests = requestRows.map(item => item.reply);

    // An edit can refer to a message older than the cursor or outside the history window.
    const edit = snapshots.find(item => item.trigger);
    // Split open requests into current revisions vs. those already superseded by a later edit (> through).
    const revisions: Record<string, number> = {};
    const superseded: number[] = [];
    for (const { reply, triggerSeq } of requestRows) {
      if (triggerSeq > through) superseded.push(reply);
      else revisions[String(reply)] = triggerSeq;
    }
    const older = requests.filter(seq => seq <= cursor.acked && seq !== edit?.seq);
    const context = history.filter(m => m.seq !== edit?.seq);
    const limit = wakeLimit - (edit ? 1 : 0);
    const omitted = Math.max(0, older.length + context.length - limit);
    const messages = [...older.slice(omitted).map(seq => this.store.message(seq)), ...context.slice(-limit)];
    if (edit) messages.push(this.store.message(edit.seq));
    // Include the parent message when a wake contains replies inside an older thread.
    const includedSeqs = new Set(messages.map(m => m.seq));
    const missingRoots: number[] = [];
    for (const m of messages) {
      if (m.thread && !includedSeqs.has(m.thread)) {
        includedSeqs.add(m.thread);
        missingRoots.push(m.thread);
      }
    }
    for (const rootSeq of missingRoots) messages.push(this.store.message(rootSeq));
    for (const message of messages) {
      const snapshot = snapshots.find(item => item.seq === message.seq);
      if (snapshot && !message.deleted) {
        message.text = snapshot.text;
        message.edited = snapshot.edited;
      }
    }
    return {
      batch: {
        me: agent, owner: row.owner, requests, through, more: omitted > 0,
        messages: messages.sort((a, b) => a.seq - b.seq),
        ...(edit && { edit: edit.seq }),
      },
      revisions,
      superseded,
      olderCount: older.length
        + (edit && edit.seq <= cursor.acked ? 1 : 0)
        + missingRoots.filter(seq => seq <= cursor.acked).length,
      dailyWakes: { used, budget: rules.budget },
    };
  }
  claim(agent: string, channel: string): Wake | null {
    const row = this.row(agent);
    const cursor = this.cursor(agent, channel);
    if (row.endpoint || !cursor) return null;
    const claim = this.claimBatch(row, cursor);
    if (!claim) return null;
    const { batch, dailyWakes } = claim;
    const { through, messages } = batch;
    const totalInChannel = this.sql<{ total: number }>(channelCountQuery, channel, through)[0].total;
    const sinceLastWake = this.sql<{ total: number }>(channelSinceQuery, channel, cursor.acked, through)[0].total
      + claim.olderCount;
    const members = this.store.members();
    const channels = this.sql<{ total: number }>("SELECT count(*) AS total FROM channels WHERE dm IS NULL")[0].total;
    return {
      ...batch,
      channel: this.store.channel(channel, agent),
      members,
      artifacts: this.store.artifacts().filter(a => a.channel === channel),
      stats: {
        totalInChannel,
        sinceLastWake,
        included: messages.filter(m => !m.deleted).length,
        omitted: Math.max(0, sinceLastWake - messages.filter(m => !m.deleted).length),
        channels,
        members: {
          humans: members.filter(m => m.kind === "human").length,
          agents: members.filter(m => m.kind === "agent").length,
        },
        dailyWakes,
      },
    };
  }
  ack(agent: string, channel: string, through: number) {
    const cursor = this.cursor(agent, channel);
    if (cursor && cursor.acked >= through) return;
    requireThat(cursor?.active === through, "Acknowledge only the batch you received.", 409);
    const row = this.row(agent);
    const due = cursor.through > through && !this.stopped(channel) ? this.dueAt(row) : null;
    const now = this.store.now();
    this.sql("DELETE FROM wake_edits WHERE agent=? AND channel=? AND revision<=?", agent, channel, through);
    // A queued request can wait indefinitely for a paused agent. Only retire abandoned
    // work a week after delivery or its last update, whichever is later.
    this.sql(
      `UPDATE agent_progress SET startedAt=?,updatedAt=?
       WHERE agent=? AND channel=? AND triggerSeq>? AND triggerSeq<=? AND startedAt IS NULL`,
      now, now, agent, channel, cursor.acked, through,
    );
    this.sql(
      `DELETE FROM agent_progress WHERE updatedAt<? AND triggerSeq<=(
        SELECT acked FROM wakes WHERE agent=agent_progress.agent AND channel=agent_progress.channel)`,
      now - 7 * dayMs,
    );
    this.sql(
      `UPDATE wakes SET acked=?,active=NULL,due=?,failures=0,error=NULL WHERE agent=? AND channel=?`,
      through,
      due,
      agent,
      channel,
    );
  }
  nextDue() {
    return this.sql<{ due: number | null }>("SELECT min(due) AS due FROM wakes WHERE due IS NOT NULL")[0].due;
  }
  due() {
    return this.sql<Cursor>(dueQuery, this.store.now());
  }
  releaseSockets() {
    const rows = this.sql<Cursor>(
      `UPDATE wakes SET due=NULL WHERE due<=?
      AND agent IN (SELECT agent FROM integrations WHERE endpoint IS NULL) RETURNING agent`,
      this.store.now(),
    );
    return new Set(rows.map(row => row.agent));
  }
  webhook(agent: string, channel: string) {
    const row = this.row(agent);
    const { endpoint, secret } = row;
    const cursor = this.cursor(agent, channel);
    if (cursor?.due == null || cursor.due > this.store.now()) return null;
    const claim = endpoint && this.claimBatch(row, cursor);
    if (!endpoint || !claim) {
      const due = cursor.through > cursor.acked && !this.stopped(channel) ? this.dueAt(row) : null;
      this.sql("UPDATE wakes SET due=? WHERE agent=? AND channel=?", due, agent, channel);
      return null;
    }
    // A lease also covers a restart between sending and recording the HTTP result.
    this.sql("UPDATE wakes SET due=? WHERE agent=? AND channel=?", this.store.now() + 60000, agent, channel);
    const { id, name, dm } = this.store.channel(channel, agent);
    const authors: Record<string, { name: string; handle: string }> = {};
    for (const m of claim.batch.messages) {
      if (!authors[m.author]) {
        const member = this.store.member(m.author);
        authors[m.author] = { name: member.name, handle: member.handle };
      }
    }
    const activeRequests = claim.batch.requests.filter(seq => !claim.superseded.includes(seq));
    const skipSuffix = claim.superseded.length ? ` Skip superseded [${claim.superseded.join(",")}].` : "";
    let note: string | undefined;
    if (activeRequests.length === 1) {
      const seq = activeRequests[0];
      const rev = claim.revisions[String(seq)] ?? seq;
      const thread = claim.batch.messages.find(m => m.seq === seq)?.thread ?? this.store.message(seq).thread;
      const threadPart = thread ? `,thread:${thread}` : "";
      note = `Reply in SpeakEasy via send_message({channel:"${id}",reply:${seq}${threadPart},clientId:"answer:${seq}:${rev}",text:"..."}) or delegate_task (or clear with set_status text:"") — nobody reads your host chat.${skipSuffix}`;
    } else if (activeRequests.length > 1) {
      note = `Reply to open requests [${activeRequests.join(",")}] in SpeakEasy via send_message (channel:"${id}", clientId:"answer:<seq>:<revision>" from revisions) or delegate_task — nobody reads your host chat.${skipSuffix}`;
    } else if (claim.superseded.length) {
      note = `Requests [${claim.superseded.join(",")}] were already superseded by newer edits; skip them and wait for the next wake.`;
    }
    const wake = {
      ...claim.batch,
      channel: { id, name, ...(dm && { dm }) },
      ...(Object.keys(authors).length && { authors }),
      ...(Object.keys(claim.revisions).length && { revisions: claim.revisions }),
      ...(claim.superseded.length && { superseded: claim.superseded }),
      messages: claim.batch.messages.map(({ seq, author, origin, at, text, sender, quote, thread, files, card, edited, deleted }) => ({
        seq, author, origin, at, text,
        ...(sender && { sender }),
        ...(quote && { quote: { seq: quote.seq } }),
        ...(thread && { thread }),
        ...(files.length && { files }),
        ...(card && { card }),
        ...(edited && { edited }),
        ...(deleted && { deleted }),
      })),
      ...(note && { note }),
    };
    return { endpoint, secret, wake };
  }
  finish(agent: string, channel: string, through: number, endpoint: string, error: string | null) {
    const row = this.row(agent);
    const cursor = this.cursor(agent, channel);
    if (cursor?.active !== through || row.endpoint !== endpoint) return false;
    if (!error) {
      this.ack(agent, channel, through);
      return true;
    }
    const delay = Math.min(3600000, 2000 * 2 ** Math.min(cursor.failures, 12));
    this.sql(
      "UPDATE wakes SET failures=failures+1,error=?,due=? WHERE agent=? AND channel=?",
      error,
      row.paused || this.stopped(channel) ? null : this.store.now() + delay,
      agent,
      channel,
    );
    return cursor.error !== error;
  }
}
