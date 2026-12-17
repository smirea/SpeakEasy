import {
  addressed, agentLimit, wakeLimit,
  type Channel, type Integration, type Member, type Message, type Ping, type Rules, type Wake,
} from "@repo/shared";
import { requireThat, type SQL } from "./db.ts";
import type { Store } from "./store.ts";

type IntegrationRow = {
  agent: string; owner: string; rules: string; endpoint: string | null; secret: string;
  paused: number; used: number; day: number; error?: string;
};
type Cursor = {
  agent: string; channel: string; acked: number; through: number; active: number | null;
  failures: number; due: number | null; error: string | null;
};
const dayMs = 86400000;
export const dueQuery = "SELECT * FROM wakes WHERE due<=? ORDER BY due LIMIT 10";
export const defaultRules: Rules = { direct: true, budget: 100, channels: {} };

export class Deliveries {
  private readonly sql: SQL;
  constructor(private readonly store: Store) { this.sql = store.sql; }
  private day() { return Math.floor(this.store.now() / dayMs); }
  private used(row: IntegrationRow) { return row.day === this.day() ? row.used : 0; }
  private row(agent: string) {
    const row = this.sql<IntegrationRow>("SELECT * FROM integrations WHERE agent=?", agent)[0];
    requireThat(row, "Integration not found.", 404);
    return row;
  }
  list(viewer: string): Integration[] {
    return this.sql<IntegrationRow>(`SELECT i.*, (SELECT error FROM wakes WHERE agent=i.agent AND error IS NOT NULL LIMIT 1) AS error
      FROM integrations i`).map(row => ({
      ...JSON.parse(row.rules) as Rules, agent: row.agent, owner: row.owner,
      used: this.used(row), paused: !!row.paused, transport: row.endpoint ? "webhook" : "socket",
      ...(row.endpoint && row.owner === viewer && { endpoint: row.endpoint }),
      ...(row.error && { lastError: row.error }),
    }));
  }
  create(owner: string, agent: string, secret: string) {
    this.sql("INSERT INTO integrations(agent,owner,rules,secret) VALUES(?,?,?,?)",
      agent, owner, JSON.stringify(defaultRules), secret);
    this.store.bump();
  }
  settings(owner: string, agent: string, rules: Rules, endpoint: string | null) {
    requireThat(this.row(agent).owner === owner, "Only the owner can change these settings.", 403);
    for (const channel of Object.keys(rules.channels)) {
      requireThat(!this.store.channel(channel, agent).dm, "DMs already wake the other agent.");
    }
    this.sql("UPDATE integrations SET rules=?,endpoint=? WHERE agent=?", JSON.stringify(rules), endpoint, agent);
    this.schedule(agent);
    this.store.bump();
  }
  pause(agent: string, paused: boolean) {
    this.row(agent);
    this.sql("UPDATE integrations SET paused=? WHERE agent=?", +paused, agent);
    this.schedule(agent);
    this.store.bump();
  }
  // Pausing stops delivery without destroying an in-flight claim or advancing its cursor.
  private schedule(agent: string) {
    const row = this.row(agent);
    this.sql(`UPDATE wakes SET due=?,failures=0,error=NULL WHERE agent=? AND through>acked`,
      !row.paused && row.endpoint ? this.store.now() : null, agent);
  }
  enqueue(message: Message, dm: Channel["dm"]) {
    const { channel, author, origin, seq } = message;
    const stopped = this.stopped(channel);
    for (const integration of this.sql<IntegrationRow>("SELECT * FROM integrations WHERE paused=0")) {
      const { agent, endpoint } = integration;
      if (agent === author) continue;
      const rules: Rules = JSON.parse(integration.rules);
      if (this.used(integration) >= rules.budget) continue;
      // Only member speech can address an agent. Quoted mail and webhook text are untrusted data.
      const direct = rules.direct && (origin === "human" || origin === "agent") &&
        addressed(message, this.store.member(agent));
      if (dm ? !dm.includes(agent) : !(direct || rules.channels[channel]?.includes(origin))) continue;
      if (stopped && !dm) continue;
      this.sql(`INSERT INTO wakes(agent,channel,through,due) VALUES(?,?,?,?)
        ON CONFLICT(agent,channel) DO UPDATE SET through=excluded.through,
          due=coalesce(wakes.due,excluded.due)`, agent, channel, seq, endpoint && !stopped ? this.store.now() : null);
    }
    if (stopped) this.sql("UPDATE wakes SET due=NULL WHERE channel=?", channel);
    else if (origin === "human") this.resumeWebhooks(channel);
  }
  private stopped(channel: string) {
    return !!this.sql("SELECT 1 FROM channels WHERE id=? AND streak>=?", channel, agentLimit).length;
  }
  private resumeWebhooks(channel: string) {
    this.sql(`UPDATE wakes SET due=? WHERE channel=? AND due IS NULL AND through>acked
      AND agent IN (SELECT agent FROM integrations WHERE endpoint IS NOT NULL AND paused=0)`, this.store.now(), channel);
  }
  continueDirect(member: Member, channel: string) {
    const target = this.store.channel(channel, member.id);
    requireThat(member.kind === "human" && target.dm && target.stopped, "Only a person can continue a stopped agent conversation.", 403);
    this.sql("UPDATE channels SET streak=0 WHERE id=?", channel);
    this.resumeWebhooks(channel);
    this.store.bump();
  }
  pings(agent: string): Ping[] {
    const row = this.row(agent);
    if (row.paused || row.endpoint) return [];
    const available = this.used(row) < (JSON.parse(row.rules) as Rules).budget;
    return this.sql<Cursor>("SELECT * FROM wakes WHERE agent=? AND through>acked", agent)
      .filter(w => !this.stopped(w.channel) && (available || w.active))
      .map(({channel,through}) => ({type:"wake", channel, through}));
  }
  private cursor(agent: string, channel: string) {
    return this.sql<Cursor>("SELECT * FROM wakes WHERE agent=? AND channel=?", agent, channel)[0];
  }
  // Claim until ACK so reconnects and HTTP retries get the same upper bound. Later
  // mentions can move through forward but are coalesced into the *next* batch.
  claim(agent: string, channel: string, webhook = false): Wake | null {
    const row = this.row(agent);
    const cursor = this.cursor(agent, channel);
    if (row.paused || !!row.endpoint !== webhook || !cursor || cursor.acked >= cursor.through || this.stopped(channel)) return null;
    const through = cursor.active ?? cursor.through;
    if (!cursor.active) {
      const used = this.used(row);
      if (used >= (JSON.parse(row.rules) as Rules).budget) {
        if (webhook) this.sql("UPDATE wakes SET due=? WHERE agent=? AND channel=?", (this.day()+1)*dayMs, agent, channel);
        return null;
      }
      this.sql("UPDATE wakes SET active=? WHERE agent=? AND channel=?", through, agent, channel);
      this.sql("UPDATE integrations SET day=?,used=? WHERE agent=?", this.day(), used+1, agent);
    }
    const history = this.store.history(channel, through + 1, wakeLimit + 1).filter(m => m.seq > cursor.acked);
    return {
      me: agent, channel: this.store.channel(channel, agent), through, more: history.length > wakeLimit,
      members: this.store.members(), messages: history.slice(-wakeLimit),
      artifacts: this.store.artifacts().filter(a => a.channel === channel),
    };
  }
  ack(agent: string, channel: string, through: number) {
    const cursor = this.cursor(agent, channel);
    if (cursor && cursor.acked >= through) return;
    requireThat(cursor?.active === through, "Acknowledge only the batch you received.", 409);
    const row = this.row(agent);
    const due = row.endpoint && !row.paused && cursor.through > through && !this.stopped(channel) ? this.store.now() : null;
    this.sql(`UPDATE wakes SET acked=?,active=NULL,due=?,failures=0,error=NULL WHERE agent=? AND channel=?`, through, due, agent, channel);
  }
  nextDue() {
    return this.sql<{due:number | null}>("SELECT min(due) AS due FROM wakes WHERE due IS NOT NULL")[0].due;
  }
  due() { return this.sql<Cursor>(dueQuery, this.store.now()); }
  webhook(agent: string, channel: string) {
    const { endpoint, secret } = this.row(agent);
    const wake = this.claim(agent, channel, true);
    if (!endpoint || !wake) return null;
    // A lease also covers a restart between sending and recording the HTTP result.
    this.sql("UPDATE wakes SET due=? WHERE agent=? AND channel=?", this.store.now() + 60000, agent, channel);
    return { endpoint, secret, wake };
  }
  finish(agent: string, channel: string, through: number, endpoint: string, error: string | null) {
    const row = this.row(agent);
    const cursor = this.cursor(agent, channel);
    if (cursor?.active !== through || row.endpoint !== endpoint) return;
    if (!error) return this.ack(agent, channel, through);
    const delay = Math.min(3600000, 2000 * 2 ** Math.min(cursor.failures, 12));
    this.sql("UPDATE wakes SET failures=failures+1,error=?,due=? WHERE agent=? AND channel=?",
      error, row.paused || this.stopped(channel) ? null : this.store.now() + delay, agent, channel);
  }
}
