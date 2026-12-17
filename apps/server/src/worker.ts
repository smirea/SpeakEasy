import { WorkerEntrypoint } from "cloudflare:workers";
import { Server, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import { z } from "zod";
import type { Identity, Message, Presence, Sync } from "@repo/shared";
import { sessionDigest } from "./accounts.ts";
import { actions, receiveMail, type Actor, type Context } from "./actions.ts";
import { handleApi, type Bindings } from "./api.ts";
import { digest, errorResponse, Problem, requireThat } from "./db.ts";
import { key } from "./input.ts";
import { deliver, push } from "./outbound.ts";
import { Store } from "./store.ts";

export { Accounts } from "./accounts.ts";
export default { fetch: handleApi };

type Client = {
  id: string;
  session: string;
  expires: number;
  machine?: string;
  activity?: Record<string, string>;
};

const status = z.object({ type: z.literal("status"), channel: key, text: z.string().trim().max(240) });

export class Workspace extends Server<Bindings> {
  static override options = { hibernate: true };
  private store: Store;
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    this.store = new Store((query, ...args) => ctx.storage.sql.exec(query, ...args).toArray() as never);
  }
  grant(user: Identity, sessions: { digest: string; expires: number }[]) {
    const { sql } = this.store;
    const fresh = !sql("SELECT 1 FROM members WHERE id=?", user.id).length;
    if (fresh) this.store.addMember(user.id, user.name, "human", user.email);
    sql("DELETE FROM sessions WHERE expires<=?", Date.now());
    for (const login of sessions)
      sql("INSERT OR REPLACE INTO sessions VALUES(?,?,?)", login.digest, user.id, login.expires);
    if (fresh) this.broadcastChange();
  }
  revoke(session: string) {
    this.store.sql("DELETE FROM sessions WHERE digest=?", session);
    this.store.sql("DELETE FROM subscriptions WHERE session=?", session);
    for (const client of this.getConnections<Client>()) {
      if (client.state?.session === session) client.close(4001, "Signed out");
    }
  }
  private async authenticate(request: Request): Promise<Actor> {
    const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (token) {
      const row = this.store.sql<{ id:string }>("SELECT id FROM members WHERE kind='agent' AND token=?", await digest(token))[0];
      requireThat(row, "Invalid agent token.", 401);
      return { member:this.store.member(row.id), session:"", expires:Number.MAX_SAFE_INTEGER };
    }
    const session = await sessionDigest(request);
    const row = this.store.sql<{ member:string; expires:number }>(
      "SELECT member,expires FROM sessions WHERE digest=? AND expires>?", session, Date.now())[0];
    requireThat(row, "Sign in to this workspace.", 401);
    return { member:this.store.member(row.member), session, expires:row.expires };
  }
  private context(): Context {
    return {
      store: this.store, env: this.env, space: this.name,
      changed: (message, posted) => {
        this.broadcastChange(message);
        if (message && posted) {
          this.ctx.waitUntil(push(this.env, this.store, this.name, message));
          this.wake(undefined, message);
        }
      },
      personal: member => this.broadcastChange(undefined, member),
      wake: agent => this.wake(agent),
    };
  }
  override async onRequest(request: Request) {
    try {
      const actor = await this.authenticate(request);
      if (this.env.APP_ENV === "development" && request.method === "POST" && new URL(request.url).pathname.endsWith("/forward")) {
        // Local exercise of the same private handoff, limited to the signed-in sender.
        const form = await request.formData();
        const sender = JSON.parse(String(form.get("email"))).sender;
        requireThat(this.store.sql("SELECT 1 FROM members WHERE id=? AND email=?", actor.member.id, sender).length,
          "Forward from your own account.", 403);
        await receiveMail(form, this.context());
        return new Response(null, {status:204});
      }
      return await actions(request, actor, this.context());
    } catch (error) {
      return errorResponse(error);
    }
  }
  async inbound(request: Request) {
    try {
      await receiveMail(await request.formData(), this.context());
      return new Response(null, { status:204 });
    } catch (error) {
      if (error instanceof Problem) return new Response(error.message, {status:422});
      return errorResponse(error);
    }
  }
  override async onConnect(client: Connection<Client>, {request}: ConnectionContext) {
    try {
      const actor = await this.authenticate(request);
      const url = new URL(request.url);
      const { member, session, expires } = actor;
      const state: Client = {id:member.id, session, expires};
      if (member.kind === "agent") state.machine = url.searchParams.get("machine")?.trim().slice(0, 64) || "Connected";
      client.setState(state);
      if (state.machine) {
        for (const ping of this.store.deliveries.pings(member.id)) client.send(JSON.stringify(ping));
      } else {
        const since = Number(url.searchParams.get("since"));
        client.send(JSON.stringify(this.store.snapshot(member.id, Number.isSafeInteger(since) ? since : 0)));
      }
      this.presence();
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      client.close(error instanceof Problem ? 4001 : 1011, "Unable to connect");
    }
  }
  override onMessage(client: Connection<Client>, data: WSMessage) {
    const state = client.state;
    if (!state || state.expires <= Date.now()) return client.close(4001, "Sign in again");
    if (data === "ping") return client.send("pong");
    if (!state.machine || typeof data !== "string") return;
    const payload = status.safeParse(tryJson(data));
    if (!payload.success) return;
    const { channel, text } = payload.data;
    const activity = { ...state.activity };
    if (text) activity[channel] = text;
    else delete activity[channel];
    client.setState({ ...state, activity });
    this.presence();
  }
  override onClose(client: Connection<Client>) { this.presence(client.id); }
  private presence(exclude?: string) {
    const result: Presence = {type:"presence", online:[], machines:{}, activity:{}};
    const clients = [...this.getConnections<Client>()].filter(c => c.id !== exclude && c.state);
    for (const client of clients) {
      const state = client.state!;
      if (!result.online.includes(state.id)) result.online.push(state.id);
      if (state.machine) result.machines[state.id] = state.machine;
      for (const [channel, text] of Object.entries(state.activity ?? {}))
        (result.activity[channel] ??= {})[state.id] = text;
    }
    const payload = JSON.stringify(result);
    for (const client of clients) if (!client.state?.machine) client.send(payload);
  }
  private broadcastChange(message?: Message, only?: string) {
    const payloads = new Map<string,string>();
    for (const client of this.getConnections<Client>()) {
      const state = client.state;
      if (!state || state.machine || (only && only !== state.id)) continue;
      if (state.expires <= Date.now()) {
        client.close(4001, "Sign in again");
        continue;
      }
      if (!payloads.has(state.id)) {
        const update: Sync = {
          type:"change", reset:false, state:this.store.state(state.id), messages:message ? [message] : [],
        };
        payloads.set(state.id, JSON.stringify(update));
      }
      client.send(payloads.get(state.id)!);
    }
  }
  private wake(only?: string, message?: Message) {
    for (const client of this.getConnections<Client>()) {
      const state = client.state;
      if (!state?.machine || (only && only !== state.id)) continue;
      for (const ping of this.store.deliveries.pings(state.id)) {
        if (!message || (ping.channel === message.channel && (ping.through === message.seq || message.origin === "human")))
          client.send(JSON.stringify(ping));
      }
    }
    this.schedule();
  }
  private schedule() {
    const due = this.store.deliveries.nextDue();
    if (due !== null) this.ctx.waitUntil(this.ctx.storage.setAlarm(due));
  }
  override async onAlarm() {
    const pending = this.store.deliveries.due();
    await Promise.all(pending.map(({agent,channel}) => deliver(this.store, agent, channel)));
    this.schedule();
    this.broadcastChange();
  }
}

function tryJson(text: string) {
  try { return JSON.parse(text); } catch { return null; }
}

// The existing email-save Worker invokes this named entrypoint over a service binding.
// No URL on the default export accepts this envelope.
export class ChannelEmail extends WorkerEntrypoint<Bindings> {
  override async fetch(request: Request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/inbound") return new Response(null, {status:404});
    const form = await request.formData();
    const { channel } = tryJson(String(form.get("email"))) ?? {};
    if (!/^[a-f0-9]{16}\.[a-f0-9]{16}$/.test(channel))
      return new Response("Use the address shown in the channel.", {status:422});
    return this.env.WORKSPACE.getByName(channel.split(".")[0]).inbound(
      new Request(request.url, {method:"POST", body:form}),
    );
  }
}
