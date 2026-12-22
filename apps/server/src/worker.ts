import { WorkerEntrypoint } from "cloudflare:workers";
import { instrumentDurableObjectWithSentry, withSentry } from "@sentry/cloudflare";
import { Server, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import { z } from "zod";
import {
  reconcileTyping,
  typingTtlMs,
  type Identity,
  type Joined,
  type Message,
  type Participant,
  type Presence,
  type Sync,
  type TypingCandidate,
} from "@repo/shared";
import { Accounts as AccountsObject, sessionDigest } from "./accounts.ts";
import { receiveMail, routeMail } from "./mail.ts";
import { actions, requestOrigin, type Actor, type Context } from "./actions.ts";
import { handleApi, type Bindings } from "./api.ts";
import { digest, errorResponse, Problem, requireThat } from "./db.ts";
import { example, prepareExample } from "./example.ts";
import { Huddles } from "./huddles.ts";
import { agentActivity, agentClaim, huddle, parse, typing } from "./input.ts";
import { getAgentRelease, handleMcp } from "./mcp.ts";
import { checkEndpoint, deliver, push } from "./outbound.ts";
import { eraseFiles, uploadAvatar } from "./files.ts";
import { identify, reportError, sentryOptions } from "./sentry.ts";
import { Store, type Login } from "./store.ts";

export const Accounts = instrumentDurableObjectWithSentry(sentryOptions, AccountsObject);
export default withSentry(sentryOptions, { fetch: handleApi } as never);

type Client = {
  id: string;
  session: string;
  expires: number;
  visible?: boolean;
  background?: boolean;
  machine?: string;
  activityKey?: string;
  typing?: { channel: string; thread?: number; reply?: number; expires: number };
  huddle?: { channel: string; peer: string; muted: boolean; joined: number; failed?: boolean; clip?: { key: string; type: string; size: number } };
};

// iPhone builds from before 2026-12-23 can't read a workspace without the fields notifications used until then.
// Remove once no phone runs one.
function sync(update: Sync): string {
  const { state } = update;
  return JSON.stringify({
    ...update,
    state: {
      ...state,
      channels: state.channels.map(channel => ({ ...channel, participated: true })),
      preferences: {
        ...state.preferences, enabled: true, humans: true, agents: false, sound: state.preferences.notify.sound, channels: {},
      },
    },
  });
}

const status = agentActivity.extend({ type: z.literal("status") });

class WorkspaceObject extends Server<Bindings> {
  static override options = { hibernate: true };
  private _store?: Store;
  private _huddles?: Huddles;
  // Retain a tombstone so even an in-flight membership grant cannot recreate the workspace.
  private erased = this.ctx.storage.kv.get<boolean>("erased") ?? false;
  constructor(ctx: DurableObjectState, env: Bindings) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  private get store() {
    return (this._store ??= new Store(
      (query, ...args) => this.ctx.storage.sql.exec(query, ...args).toArray() as never, undefined, run => this.ctx.storage.transactionSync(run),
    ));
  }
  private get huddles() {
    return (this._huddles ??= new Huddles(this.store));
  }
  private provisioned() {
    return !!this._store || this.ctx.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='members'").toArray().length > 0;
  }
  // Reject unprovisioned or erased IDs before PartyServer initializes storage.
  override async fetch(request: Request) {
    if (this.erased || !this.provisioned()) return new Response(null, { status: 404 });
    return super.fetch(request);
  }
  async erase() {
    let pageKeys: string[] | undefined;
    await this.ctx.blockConcurrencyWhile(async () => {
      if (!this.erased && this.provisioned()) {
        const keys = new Set<string>();
        for (const { key } of this.ctx.storage.sql.exec<{ key: string }>("SELECT key FROM artifacts")) keys.add(key);
        for (const { card } of this.ctx.storage.sql.exec<{ card: string }>("SELECT card FROM messages WHERE card IS NOT NULL")) {
          try {
            const parsed = JSON.parse(card) as { key?: string };
            if (typeof parsed.key === "string") keys.add(parsed.key);
          } catch {
            // Malformed card JSON cannot identify a valid page key.
          }
        }
        pageKeys = [...keys];
      }
      this.erased = true;
      this._store = undefined;
      this._huddles = undefined;
      for (const client of this.getConnections()) client.close(4001, "Workspace deleted");
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.ctx.storage.kv.put("erased", true);
    });
    await eraseFiles(this.env.FILES, this.name, pageKeys);
  }

  private seeding?: Promise<void>;
  private pendingPhotos = new Map<string, symbol>();
  async grant(user: Identity, sessions: Login[], picture?: string | null) {
    if (this.erased) return false;
    if (this.env.APP_ENV === "development" && this.name === example.id && !this.store.seq()) {
      this.seeding ??= prepareExample(this.env.FILES)
        .then(seed => {
          if (!this.erased) this.ctx.storage.transactionSync(() => seed(this.store));
        })
        .finally(() => {
          this.seeding = undefined;
        });
      await this.seeding;
    }
    if (this.erased) return false;
    if (this.store.grant(user, sessions)) this.broadcastChange();
    // Auth owns human photos. A missing photo preserves a pre-Auth avatar until
    // the member chooses a shared one. The new R2 key invalidates cached images.
    if (picture === undefined) return true;
    const match = picture ? /^data:(image\/(?:png|jpeg|gif|webp|avif));base64,(.+)$/.exec(picture) : null;
    if (picture && !match) return true;
    const turn = Symbol();
    this.pendingPhotos.set(user.id, turn);
    try {
      const hash = picture ? await digest(picture) : null;
      if (hash === this.store.authPhoto(user.id)) return true;
      const avatar = match
        ? await uploadAvatar(this.env.FILES, this.name, Buffer.from(match[2], "base64"), match[1])
        : null;
      // A newer refresh, a removal, or workspace deletion can finish while R2 is writing this image.
      if (this.erased || this.pendingPhotos.get(user.id) !== turn) {
        if (avatar) this.ctx.waitUntil(this.env.FILES.delete(this.name + "/" + avatar).catch(console.error));
        return false;
      }
      const previous = this.store.setAuthPhoto(user.id, avatar, hash);
      this.broadcastChange();
      if (previous) this.ctx.waitUntil(this.env.FILES.delete(this.name + "/" + previous).catch(console.error));
      return true;
    } catch (error) {
      // The session already works. Keep the pending grant to retry the photo on the next refresh.
      console.error("Could not refresh Auth photo");
      reportError(error, "warning", { userId: user.id });
      return false;
    } finally {
      if (this.pendingPhotos.get(user.id) === turn) this.pendingPhotos.delete(user.id);
    }
  }
  revoke(session: string, expires: number) {
    if (this.erased) return;
    this.store.revoke(session, expires);
    for (const client of this.getConnections<Client>()) {
      if (client.state?.session === session) client.close(4001, "Signed out");
    }
  }
  private async authenticate(request: Request): Promise<Actor> {
    const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (token) {
      const row = this.store.sql<{ id: string }>(
        "SELECT id FROM members WHERE kind='agent' AND token=?",
        await digest(token),
      )[0];
      requireThat(row, "Invalid agent token.", 401);
      const member = this.store.member(row.id);
      identify({ id: member.id, name: member.name });
      return { member, session: "", expires: Number.MAX_SAFE_INTEGER };
    }
    const session = await sessionDigest(request);
    const row = this.store.session(session);
    requireThat(row, "Sign in to this workspace.", 401);
    const member = this.store.member(row.member);
    const email = this.store.sql<{ email: string | null }>("SELECT email FROM members WHERE id=?", member.id)[0]?.email;
    identify({ id: member.id, name: member.name, ...(email ? { email } : {}) });
    return { member, session, expires: row.expires };
  }
  private context(): Context {
    return {
      store: this.store,
      env: this.env,
      space: this.name,
      changed: (message, event, deleted = []) => {
        const batch = message ? [message, ...deleted] : [];
        const roots = new Set(batch.map(m => m.thread).filter((t): t is number => t != null));
        for (const root of roots) {
          if (!batch.some(m => m.seq === root)) batch.push(this.store.message(root));
        }
        this.broadcastChange(batch);
        if (message && event === "post") {
          const viewing = new Set<string>();
          const now = Date.now();
          let typingCleared = false;
          for (const client of this.getConnections<Client>()) {
            const { state } = client;
            if (
              state?.typing &&
              state.id === message.author &&
              state.typing.channel === message.channel &&
              (state.typing.thread ?? undefined) === (message.thread ?? undefined)
            ) {
              client.setState({ ...state, typing: undefined });
              typingCleared = true;
            }
            if (!state?.visible || state.expires <= now || client.readyState !== WebSocket.OPEN) continue;
            // Sleep can drop the tab's hidden event. Visible tabs ping every 25s.
            const ping = this.ctx.getWebSocketAutoResponseTimestamp(client);
            if (ping && now - ping.getTime() < 35000) viewing.add(state.id);
          }
          if (typingCleared) this.presence();
          this.ctx.waitUntil(push(this.env, this.store, this.name, message, viewing));
        }
        if (message && event) {
          this.ping(undefined, message, event === "edit" ? this.store.seq() : undefined);
          this.schedule();
        }
      },
      personal: member => this.broadcastChange(undefined, member),
      progressChanged: () => this.presence(undefined, true),
      wake: agent => {
        this.ping(agent);
        this.schedule();
      },
      schedule: () => this.schedule(),
      setStatus: (agent, channel, text) => this.setAgentStatus(agent, channel, text),
    };
  }
  private setAgentStatus(agent: string, channel: string, text: string) {
    const { kv } = this.ctx.storage;
    const now = Date.now();
    const all = kv.get<Record<string, Record<string, { text: string; expires: number }>>>("agent-status") ?? {};
    for (const [id, channels] of Object.entries(all)) {
      for (const [ch, entry] of Object.entries(channels)) {
        if (entry.expires <= now) delete channels[ch];
      }
      if (!Object.keys(channels).length) delete all[id];
    }
    const current = all[agent] ?? {};
    if (!text && !current[channel]) return;
    if (text) current[channel] = { text, expires: now + 300000 };
    else delete current[channel];
    if (Object.keys(current).length) all[agent] = current;
    else delete all[agent];
    kv.put("agent-status", all);
    this.presence();
    this.schedule();
  }
  override async onRequest(request: Request) {
    if (this.erased) return new Response(null, { status: 404 });
    try {
      const url = new URL(request.url);
      const endpoint = url.pathname.split("/").pop();
      if (request.method === "POST" && endpoint === "agent-claim") {
        const parsed = parse(agentClaim, await request.json());
        if (parsed.webhookUrl) checkEndpoint(parsed.webhookUrl, this.env.APP_ENV === "development");
        const mcpOrigin = requestOrigin(request, this.env.APP_ENV === "development");
        const mcpUrl = new URL(url.pathname.replace(/\/agent-claim$/, "/mcp"), mcpOrigin).href;
        const bearer = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll("-", "")}`;
        const claimed = this.store.claimAgent(await digest(parsed.token), {
          name: parsed.name,
          handle: parsed.handle,
          channels: parsed.channels,
          tokenHash: await digest(bearer),
          secret: parsed.webhookUrl === null ? crypto.randomUUID() : parsed.secret,
          endpoint: parsed.webhookUrl,
        });
        if (claimed.reconnected) {
          for (const client of this.getConnections<Client>()) {
            if (client.state?.id === claimed.member.id && client.state.machine) {
              if (client.state.activityKey) this.ctx.storage.kv.delete(client.state.activityKey);
              client.close(4001, "Agent reconnected");
            }
          }
        }
        const ctx = this.context();
        ctx.changed();
        ctx.wake(claimed.member.id);
        return Response.json(
          { member: claimed.member, token: bearer, mcpUrl, reconnected: claimed.reconnected },
          { headers: { "cache-control": "no-store" } },
        );
      }
      const actor = await this.authenticate(request);
      if (endpoint === "mcp") {
        return await handleMcp(request, actor, this.context());
      }
      if (
        this.env.APP_ENV === "development" &&
        request.method === "POST" &&
        endpoint === "forward"
      ) {
        // Local exercise of the same private handoff, limited to the signed-in sender.
        const form = await request.formData();
        const emailPayload = tryJson(String(form.get("email")));
        const sender = typeof emailPayload?.sender === "string" ? emailPayload.sender.trim().toLowerCase() : "";
        requireThat(
          sender && this.store.sql("SELECT 1 FROM members WHERE id=? AND lower(email)=?", actor.member.id, sender).length,
          "Forward from your own account.",
          403,
        );
        return await routeMail(form, this.env);
      }
      return await actions(request, actor, this.context());
    } catch (error) {
      return errorResponse(error);
    }
  }
  hasMailChannel(user: string, sender: string, name: string) {
    if (this.erased) return false;
    return !!this.store.mailChannel(user, sender, name);
  }
  async inbound(request: Request, user: string, name: string) {
    if (this.erased) return new Response(null, { status: 404 });
    try {
      await receiveMail(await request.formData(), this.context(), user, name);
      return new Response(null, { status: 204 });
    } catch (error) {
      if (error instanceof Problem) return new Response(error.message, { status: 422 });
      return errorResponse(error);
    }
  }
  override async onConnect(client: Connection<Client>, { request }: ConnectionContext) {
    if (this.erased) return client.close(4001, "Workspace deleted");
    try {
      const actor = await this.authenticate(request);
      const url = new URL(request.url);
      const { member, session, expires } = actor;
      const state: Client = {
        id: member.id,
        session,
        expires,
        ...(member.kind !== "agent" && url.searchParams.get("background") === "1" && { background: true }),
      };
      if (member.kind === "agent") {
        // A reconnect after sleep may beat the old connection's close event.
        for (const other of this.getConnections<Client>()) {
          if (other.id !== client.id && other.state?.id === member.id && other.readyState === WebSocket.OPEN) {
            if (other.state.activityKey) this.ctx.storage.kv.delete(other.state.activityKey);
            other.close(4009, "Replaced by a new connector");
          }
        }
        state.machine = url.searchParams.get("machine")?.trim().slice(0, 64) || "Connected";
        state.activityKey = crypto.randomUUID();
      }
      client.setState(state);
      if (state.machine) {
        for (const ping of this.store.deliveries.pings(member.id)) client.send(JSON.stringify(ping));
      } else {
        const since = Number(url.searchParams.get("since"));
        client.send(sync(this.store.snapshot(member.id, Number.isSafeInteger(since) ? since : 0)));
      }
      this.presence();
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error);
      client.close(error instanceof Problem ? 4001 : 1011, "Unable to connect");
    }
  }
  override onMessage(client: Connection<Client>, data: WSMessage) {
    if (this.erased) return;
    const state = client.state;
    if (!state || state.expires <= Date.now()) return client.close(4001, "Sign in again");
    if (!state.machine && (data === "visible" || data === "hidden" || data === "background")) {
      const visible = data === "visible";
      const background = data === "background";
      const clearedTyping = !visible && !!state.typing;
      if (state.visible !== visible || !!state.background !== background || clearedTyping) {
        const backgroundChanged = !!state.background !== background;
        client.setState({ ...state, visible, background, ...(clearedTyping ? { typing: undefined } : {}) });
        if (backgroundChanged || clearedTyping) this.presence();
        if (clearedTyping) this.schedule();
      }
      return;
    }
    if (typeof data !== "string") {
      const current = state.huddle;
      if (current?.clip && data instanceof ArrayBuffer && this.huddles.append(current.channel, current.peer, current.clip, data)) {
        const clip = { ...current.clip, size: current.clip.size + data.byteLength };
        client.setState({ ...state, huddle: { ...current, clip } });
      }
      return;
    }
    if (!state.machine) {
      if (data.length <= 16384) {
        const parsed = tryJson(data);
        if (!this.typingMessage(client, state, parsed)) this.huddleMessage(client, state, parsed);
      }
      return;
    }
    if (!state.activityKey) return;
    const payload = status.safeParse(tryJson(data));
    if (!payload.success) return;
    const { channel, text, reply } = payload.data;
    if (reply !== undefined) {
      try {
        this.store.channel(channel, state.id);
        if (this.store.deliveries.updateProgress(state.id, channel, text, reply)) this.presence(undefined, true);
      } catch (error) {
        if (!(error instanceof Problem)) throw error;
      }
      return;
    }
    try {
      this.store.channel(channel, state.id);
    } catch (error) {
      if (error instanceof Problem) return;
      throw error;
    }
    // Per-channel status can outgrow the hibernating socket attachment.
    const { kv } = this.ctx.storage;
    const activity = kv.get<Record<string, string>>(state.activityKey) ?? {};
    if (text) activity[channel] = text;
    else delete activity[channel];
    kv.put(state.activityKey, activity);
    this.presence();
  }
  private typingMessage(client: Connection<Client>, state: Client, raw: unknown) {
    const parsed = typing.safeParse(raw);
    if (!parsed.success) return false;
    const message = parsed.data;
    if (message.type === "typing-stop") {
      if (!state.typing) return true;
      client.setState({ ...state, typing: undefined });
      this.presence();
      this.schedule();
      return true;
    }
    const { channel, thread, reply } = message;
    let resolvedThread: number | null;
    try {
      ({ thread: resolvedThread } = this.store.authorizePost(channel, state.id, reply, thread));
    } catch (error) {
      if (error instanceof Problem) return true;
      throw error;
    }
    const nextThread = resolvedThread ?? undefined;
    const nextReply = !nextThread && reply && !this.store.message(reply).deleted ? reply : undefined;
    const now = Date.now();
    const prev = state.typing;
    const changed = !prev || prev.expires <= now || prev.channel !== channel || prev.thread !== nextThread || prev.reply !== nextReply;
    client.setState({
      ...state,
      typing: {
        channel,
        ...(nextThread && { thread: nextThread }),
        ...(nextReply && { reply: nextReply }),
        expires: now + typingTtlMs,
      },
    });
    if (changed) this.presence();
    this.schedule();
    return true;
  }
  private huddleMessage(client: Connection<Client>, state: Client, raw: unknown) {
    const parsed = huddle.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    const current = state.huddle;
    if (message.type === "signal") {
      // Peer IDs belong to a single join, even when the same tab leaves and rejoins.
      if (!current || current.peer !== message.from || message.to === current.peer) return;
      for (const other of this.getConnections<Client>()) {
        const target = other.state;
        if (target?.huddle?.peer !== message.to || target.huddle.channel !== current.channel) continue;
        if (target.expires > Date.now() && other.readyState === WebSocket.OPEN) other.send(JSON.stringify(message));
        return;
      }
      return;
    }
    if (message.type === "join") {
      const { channel, muted, request } = message;
      const valid = this.store.sql("SELECT 1 FROM channels WHERE id=? AND dm IS NULL", channel).length;
      const others = [...this.getConnections<Client>()].filter(c => c.state?.id === state.id && c.state.huddle);
      // An automatic reconnect must not take the microphone back from a newer join in another tab.
      const allowed = valid && (!message.resume || (
        others.every(c => c.state?.huddle?.peer === message.previousPeer) && this.huddles.resume(channel, message.resume)
      ));
      const peer = allowed ? crypto.randomUUID() : null;
      client.send(JSON.stringify({ type: "joined", request, peer } satisfies Joined));
      if (!peer) return;
      // Move the microphone between tabs instead of connecting someone to themselves.
      for (const other of others) other.setState({ ...other.state!, huddle: undefined });
      client.setState({ ...state, huddle: { channel, peer, muted, joined: Date.now() } });
    } else {
      if (!current) return;
      if (message.type === "clip") {
        if (this.huddles.live(current.channel)?.recorder !== current.peer) return;
        const clip = { key: crypto.randomUUID(), type: message.format, size: 0 };
        client.setState({ ...state, huddle: { ...current, clip } });
        return;
      }
      if (message.type === "stop-saving") this.huddles.stopSaving(current.channel, state.id);
      else if (message.type === "recorder-failed") {
        client.setState({ ...state, huddle: { ...current, failed: true, clip: undefined } });
      } else client.setState({ ...state, huddle: message.type === "mute" ? { ...current, muted: message.muted } : undefined });
    }
    this.presence();
  }
  override onClose(client: Connection<Client>) {
    if (this.erased) return;
    if (client.state?.activityKey) this.ctx.storage.kv.delete(client.state.activityKey);
    this.presence(client);
    if (client.state?.typing) this.schedule();
  }
  private presence(exclude?: Connection<Client>, progressChanged = false) {
    const now = Date.now();
    const result: Presence = { type: "presence", now, online: [], machines: {}, activity: {}, huddles: {}, typing: [] };
    if (progressChanged) result.progress = this.store.deliveries.progress();
    const rosters = new Map<string, Participant[]>();
    const failed = new Set<string>();
    const typingCandidates: TypingCandidate[] = [];
    const clients = [...this.getConnections<Client>()].filter(
      c => c !== exclude && c.state && c.state.expires > now && c.readyState === WebSocket.OPEN,
    );
    for (const client of clients) {
      let state = client.state!;
      let stateChanged = false;
      if (!state.background && !result.online.includes(state.id)) result.online.push(state.id);
      if (state.machine) result.machines[state.id] = state.machine;
      if (state.huddle) {
        const { channel, peer, muted, joined } = state.huddle;
        const ping = this.ctx.getWebSocketAutoResponseTimestamp(client);
        if (now - Math.max(joined, ping?.getTime() ?? 0) > 90000) {
          state = { ...state, huddle: undefined };
          stateChanged = true;
        } else {
          if (state.huddle.failed) failed.add(peer);
          const participants = rosters.get(channel) ?? [];
          participants.push({ member: state.id, peer, muted });
          rosters.set(channel, participants);
        }
      }
      if (state.typing) {
        if (state.typing.expires <= now) {
          state = { ...state, typing: undefined };
          stateChanged = true;
        } else {
          typingCandidates.push({
            member: state.id,
            channel: state.typing.channel,
            ...(state.typing.thread && { thread: state.typing.thread }),
            ...(state.typing.reply && { reply: state.typing.reply }),
            expires: state.typing.expires,
          });
        }
      }
      if (stateChanged) client.setState(state);
      if (!state.activityKey) continue;
      const activity = this.ctx.storage.kv.get<Record<string, string>>(state.activityKey);
      for (const [channel, text] of Object.entries(activity ?? {})) (result.activity[channel] ??= {})[state.id] = text;
    }
    result.typing = reconcileTyping(typingCandidates, now);
    result.huddles = this.huddles.reconcile(rosters, failed, exclude?.state?.huddle?.channel);
    if (rosters.size || this.huddles.nextDue() !== null || typingCandidates.length) this.schedule();
    const mcpStatus =
      this.ctx.storage.kv.get<Record<string, Record<string, { text: string; expires: number }>>>("agent-status") ?? {};
    let pruned = false;
    for (const [agentId, channels] of Object.entries(mcpStatus)) {
      for (const [channel, entry] of Object.entries(channels)) {
        if (entry.expires > now && entry.text) (result.activity[channel] ??= {})[agentId] = entry.text;
        else {
          delete channels[channel];
          pruned = true;
        }
      }
      if (!Object.keys(channels).length) {
        delete mcpStatus[agentId];
        pruned = true;
      }
    }
    if (pruned) this.ctx.storage.kv.put("agent-status", mcpStatus);
    const payload = JSON.stringify(result);
    for (const client of clients) if (!client.state?.machine) safeSend(client, payload);
  }
  private broadcastChange(messages: Message[] = [], only?: string) {
    const payloads = new Map<string, string>();
    for (const client of this.getConnections<Client>()) {
      const state = client.state;
      if (!state || state.machine || (only && only !== state.id) || client.readyState !== WebSocket.OPEN) continue;
      if (state.expires <= Date.now()) {
        client.close(4001, "Sign in again");
        continue;
      }
      if (!payloads.has(state.id)) {
        payloads.set(state.id, sync({ type: "change", reset: false, state: this.store.state(state.id), messages }));
      }
      safeSend(client, payloads.get(state.id)!);
    }
  }
  private ping(only?: string, message?: Message, editRevision?: number) {
    for (const client of this.getConnections<Client>()) {
      const state = client.state;
      if (!state?.machine || client.readyState !== WebSocket.OPEN || (only && only !== state.id)) continue;
      for (const ping of this.store.deliveries.pings(state.id)) {
        if (
          !message ||
          (ping.channel === message.channel &&
            (ping.through === (editRevision ?? message.seq) || (!editRevision && message.origin === "human")))
        )
          safeSend(client, JSON.stringify(ping));
      }
    }
  }
  private nextStatusExpiry() {
    const mcpStatus =
      this.ctx.storage.kv.get<Record<string, Record<string, { text: string; expires: number }>>>("agent-status") ?? {};
    let next: number | null = null;
    for (const channels of Object.values(mcpStatus)) {
      for (const entry of Object.values(channels)) next = next === null ? entry.expires : Math.min(next, entry.expires);
    }
    return next;
  }
  private nextTypingExpiry(now = Date.now()) {
    let next: number | null = null;
    for (const client of this.getConnections<Client>()) {
      const state = client.state;
      if (!state?.typing || state.expires <= now || client.readyState !== WebSocket.OPEN) continue;
      next = next === null ? state.typing.expires : Math.min(next, state.typing.expires);
    }
    return next;
  }
  private schedule() {
    let due = this.store.deliveries.nextDue();
    const huddleDue = this.huddles.nextDue();
    if (huddleDue !== null) due = Math.min(due ?? Infinity, huddleDue);
    const statusDue = this.nextStatusExpiry();
    if (statusDue !== null) due = Math.min(due ?? Infinity, statusDue);
    const typingDue = this.nextTypingExpiry();
    if (typingDue !== null) due = Math.min(due ?? Infinity, typingDue);
    this.ctx.waitUntil(due === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(due));
  }
  override async onAlarm() {
    if (this.erased) return;
    const now = Date.now();
    const statusDue = this.nextStatusExpiry();
    const typingDue = this.nextTypingExpiry(now);
    if (
      this.store.sql("SELECT 1 FROM huddles WHERE ended IS NULL LIMIT 1").length ||
      (statusDue !== null && statusDue <= now) ||
      (typingDue !== null && typingDue <= now)
    ) {
      this.presence();
    }
    const pending = this.huddles.pending();
    if (pending) {
      try {
        const messages = await this.huddles.publish(pending, this.env.FILES, this.name);
        if (this.erased) return;
        for (const message of messages) this.context().changed(message, "post");
      } catch (error) {
        console.error("Huddle publish failed", error);
        reportError(error);
        if (!this.erased) this.huddles.defer(pending);
      }
    }
    if (this.erased) return;
    const { deliveries } = this.store;
    const ready = deliveries.releaseSockets();
    for (const agent of ready) this.ping(agent);
    if (ready.size) this.broadcastChange();
    const release = await getAgentRelease(this.store.features());
    if (this.erased) return;
    // Report each acknowledgement immediately, even if another webhook is still waiting.
    await Promise.all(deliveries.due().map(async ({ agent, channel }) => {
      if (await deliver(this.store, agent, channel, release.version) && !this.erased) this.broadcastChange();
    }));
    if (!this.erased) this.schedule();
  }
}

export type Workspace = WorkspaceObject;
export const Workspace = instrumentDurableObjectWithSentry(sentryOptions, WorkspaceObject as never);

function safeSend(client: Connection<Client>, payload: string) {
  try {
    client.send(payload);
  } catch {
    /* Closing sockets drop the message; reconnect syncs missed state. */
  }
}

function tryJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// The existing email-save Worker invokes this named entrypoint over a service binding.
// No URL on the default export accepts this envelope.
export class ChannelEmail extends WorkerEntrypoint<Bindings> {
  override async fetch(request: Request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/inbound")
      return new Response(null, { status: 404 });
    try {
      return await routeMail(await request.formData(), this.env);
    } catch (error) {
      if (error instanceof Problem) return new Response(error.message, { status: 422 });
      return errorResponse(error);
    }
  }
}
