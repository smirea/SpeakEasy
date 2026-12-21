import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
  channelForPath,
  channelPath,
  defaultPreferences,
  historyLimit,
  mergeMessages,
  newItems,
  shouldNotify,
  type Artifact,
  type ArtifactChange,
  type Channel,
  type Member,
  type Preferences,
  type Joined,
  type ListItem,
  type Rates,
  type VoteLevel,
  type Signal,
  type Message,
  type Presence,
  type Quote,
  type Session,
  type Space,
  type State,
  type Sync,
} from "@repo/shared";
import { cached, errorText, forget, remember, request } from "./api.ts";
import { Voice } from "./huddle.svelte.ts";
import { alertMessage, notifyInTab } from "./notifications.ts";

export type Outgoing = { message: Message; files: File[]; error?: string };
type Saved = { state: State; messages: Message[] };
export type ListOp = { op: string; [field: string]: unknown };

export class Room {
  readonly base: string;
  readonly artifactChanges = new Set<(scope?: string) => void>();
  private readonly cacheKey: string;
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private timeout?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private save?: ReturnType<typeof setTimeout>;
  private failureCount = 0;
  private tempSeq = 0;
  private lastRead = new Map<string, number>();
  private bannerTimeout?: ReturnType<typeof setTimeout>;
  private ratesRequested = false;
  private listWrites: Promise<unknown> = Promise.resolve();
  private listsSeen = 0;

  state = $state.raw<State>({
    seq: 0,
    me: "",
    members: [],
    channels: [],
    integrations: [],
    progress: [],
    preferences: defaultPreferences,
    emoji: [],
    artifacts: [],
  });
  presence = $state.raw<Presence>({ type: "presence", online: [], huddles: {}, activity: {}, machines: {} });
  clockOffset = $state(0);
  readonly voice = new Voice(this);
  sendVoice(data: string | Blob) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(data);
  }
  connected = $state(false);
  disconnected = $state(false);
  notice = $state("");
  notification = $state.raw<Message | null>(null);
  pageId = $state("");
  pinnedPage = $state.raw<Artifact | null>(null);
  showPages = $state(false);
  messages = $state.raw<Message[]>([]);
  outgoing = $state.raw<Outgoing[]>([]);
  end = $state.raw<string[]>([]);
  threadLoaded = $state.raw<number[]>([]);
  threadEnd = $state.raw<number[]>([]);
  threadSeen = $state.raw<Record<number, number>>({});
  pendingThread = $state<number | null>(null);
  rates = $state.raw<Rates | null>(null);

  channels = $derived(this.state.channels);
  members = $derived(this.state.members);
  emoji = $derived(this.state.emoji);
  me = $derived(this.member(this.state.me));
  // Only mount the conversation when its channel is present. A link can arrive
  // before the first sync, or before a newly created channel is in the cache.
  channel = $derived.by(() => {
    const name = page.params.room;
    if (name) return channelForPath(name, this.channels, this.members);
    const legacy = page.url.searchParams.get("c");
    if (legacy) return this.channels.find(c => c.id === legacy);
    const last = cached<string>(this.cacheKey + ":channel");
    return this.channels.find(c => c.id === last) ?? this.channels[0];
  });
  channelId = $derived(this.channel?.id ?? "");
  timeline = $derived(this.messages.filter(m => m.channel === this.channel?.id && !m.thread));
  threads = $derived(Map.groupBy(this.messages.filter(m => m.channel === this.channel?.id && m.thread), m => m.thread!));
  progress = $derived(Map.groupBy(this.state.progress ?? [], p => p.reply));
  threadProgress = $derived(Map.groupBy((this.state.progress ?? []).filter(p => p.thread), p => p.thread!));
  pages = $derived(this.state.artifacts.filter(a => a.channel === this.channel?.id));
  page = $derived(this.pages.find(p => p.id === this.pageId) ?? this.pages[0]);
  unread = $derived(this.channels.reduce((n, c) => c.unread + n, 0));
  trip = $derived(this.state.trip);
  currency = $derived(this.state.preferences.currency ?? "");
  // No channel path starts with "-", so that segment holds the views that aren't conversations.
  listsRoute = $derived(/^-\/lists(?:\/([a-f0-9]{16}))?\/?$/.exec(page.params.room ?? ""));
  /** The list or item a link points at. */
  listTarget = $derived(this.listsRoute?.[1] ?? "");
  listItem = $derived(this.trip?.lists.flatMap(list => list.items).find(item => item.id === this.listTarget));
  listSource = $derived(this.state.artifacts.find(a => a.id === this.listItem?.source));
  newItems = $derived(this.trip ? newItems(this.trip, this.state.me) : []);

  constructor(
    readonly space: Space,
    readonly user: string,
    readonly role: () => Session["role"],
  ) {
    this.base = `/api/w/${space.id}`;
    this.cacheKey = `room:${user}:${space.id}`;
    const saved = cached<Saved>(this.cacheKey);
    if (saved?.state?.me === user) {
      this.state = saved.state;
      this.messages = saved.messages;
    }
    this.threadSeen = cached<Record<number, number>>(this.cacheKey + ":threads") ?? {};
    remember("workspace", space.id);
    $effect.pre(() => {
      if (!this.channelId) return;
      this.notification = null;
      this.restorePage();
      remember(this.cacheKey + ":channel", this.channelId);
    });
    $effect(() => {
      if (!this.trip || !this.connected || this.ratesRequested) return;
      this.ratesRequested = true;
      // Without rates, prices show as entered. A failed load is tried again on the next connection or list change.
      this.call<Rates | null>("rates").catch(() => null).then(rates => {
        this.rates = rates;
        this.ratesRequested = !!rates;
      });
    });
    $effect(() => {
      if (page.url.hash) return;
      const target = page.url.searchParams.get("item") ?? page.url.searchParams.get("list");
      if (target && /^[a-f0-9]{16}$/.test(target)) {
        if (this.trip) return void goto(this.listsPath(target), { replace: true });
        // A cached state from before the lists were switched on catches up on the first sync.
        if (!this.connected) return;
        this.toast("Lists are off in this workspace.");
      }
      if (this.listsRoute) {
        if (page.url.search) void goto(page.url.pathname, { replace: true, reset: false });
        return;
      }
      if (!this.channel) return;
      const threadParam = Number(page.url.searchParams.get("thread"));
      if (Number.isInteger(threadParam) && threadParam > 0) this.pendingThread = threadParam;
      const id = page.url.searchParams.get("page");
      if (id) {
        const target = this.pages.find(p => p.id === id);
        if (target) this.openPage(target);
        // A copied link can reach a stale channel cache before the first sync.
        else if (!this.connected) return;
        else this.toast("Page unavailable in this channel.");
      }
      const path = this.path(this.channel);
      if (page.url.pathname !== path || page.url.search)
        void goto(path, { replace: true, reset: false });
    });
  }
  path(channel: Channel) {
    return channelPath(this.space.slug, channel, this.members);
  }
  listsPath(target = "") {
    return `/${encodeURIComponent(this.space.slug)}/-/lists${target && "/" + target}`;
  }
  member(id: string): Member {
    return this.members.find(m => m.id === id) ?? { id, name: "Member", handle: "member", kind: "human" };
  }
  agentStatus(id: string) {
    const info = this.state.integrations.find(i => i.agent === id);
    const machine = this.presence.machines[id];
    if (info?.paused) return { label: "Paused", reason: "is paused" };
    if (info?.needsToken) return { label: "Not connected", reason: "hasn’t been connected yet" };
    if (info && !info.connected && !machine) return { label: "On demand", reason: "only replies when its owner runs it" };
    if (info && info.used >= info.budget) return { label: "Daily limit", reason: "has reached the daily wake limit" };
    if (info?.lastError) return { label: "Retrying", reason: "couldn’t receive the message and will retry" };
    if (info?.connected) return { label: "Connected", online: true };
    if (machine) return { label: machine, online: true };
    return { label: "Not connected", reason: "hasn’t been connected yet" };
  }
  fileUrl = (key: string) => `${this.base}/file?key=${encodeURIComponent(key)}`;
  call<T = unknown>(path: string, body?: unknown, method?: string) {
    return request<T>(this.base + "/" + path, body, method);
  }
  async updatePreferences(changes: Partial<Preferences>) {
    await this.call("preferences", changes);
    this.state = { ...this.state, preferences: { ...this.state.preferences, ...changes } };
    this.cache();
  }
  /**
   * Resolves to nothing, after reporting why, when the change was refused.
   * Writes go out one at a time, so quick taps reach the server in the order they were made.
   */
  updateLists(ops: ListOp[]) {
    const write = this.listWrites
      .then(() => this.call<{ results: { list?: string; item?: string }[] }>("lists", { ops }))
      .catch(error => void this.report(error));
    this.listWrites = write;
    return write;
  }
  // Show a tap at once. The next sync carries what the server made of it.
  private patchItem(id: string, change: (item: ListItem) => Partial<ListItem>) {
    const trip = this.state.trip;
    if (!trip) return;
    const lists = trip.lists.map(list => ({
      ...list,
      items: list.items.map(item => (item.id === id ? { ...item, ...change(item) } : item)),
    }));
    this.state = { ...this.state, trip: { ...trip, lists } };
  }
  // Touches only this person's vote, so everyone else's stay as the latest sync left them.
  private withVote(item: ListItem, level: VoteLevel | undefined | null) {
    const { [this.user]: _, ...votes } = item.votes;
    return { votes: level ? { ...votes, [this.user]: level } : votes };
  }
  // A refused tap is put back only while the guess still shows: a sync that came meanwhile is newer.
  async vote(item: ListItem, level: VoteLevel | null) {
    this.patchItem(item.id, now => this.withVote(now, level));
    if (await this.updateLists([{ op: "vote", item: item.id, level }])) return;
    this.patchItem(item.id, now => ((now.votes[this.user] ?? null) === level ? this.withVote(now, item.votes[this.user]) : {}));
  }
  async setItemState(item: ListItem, state: ListItem["state"]) {
    this.patchItem(item.id, () => ({ state }));
    if (await this.updateLists([{ op: "set-state", item: item.id, state }])) return;
    this.patchItem(item.id, now => (now.state === state ? { state: item.state } : {}));
  }
  seeLists() {
    const latest = this.newItems[0]?.item.n ?? 0;
    if (latest <= this.listsSeen || document.hidden || !this.connected) return;
    this.listsSeen = latest;
    void this.updateLists([{ op: "seen" }]).then(done => {
      if (!done) this.listsSeen = 0;
    });
  }
  report = (error: unknown) => {
    this.toast(errorText(error));
  };
  toast(text: string) {
    if (this.bannerTimeout) clearTimeout(this.bannerTimeout);
    this.notice = text;
    this.bannerTimeout = setTimeout(() => (this.notice = ""), 4500);
  }
  private restorePage() {
    this.pinnedPage = null;
    const saved = cached<string>(this.cacheKey + ":page:" + this.channelId);
    this.pageId = saved ?? "";
    this.showPages = saved !== "closed" && matchMedia("(min-width: 1050px)").matches;
  }
  openPage(page?: Artifact) {
    this.pinnedPage = null;
    this.pageId = page?.id ?? "";
    this.showPages = !!page;
    remember(this.cacheKey + ":page:" + this.channelId, page?.id ?? "closed");
  }
  private cache() {
    clearTimeout(this.save);
    this.save = setTimeout(() => {
      const messages = this.channels.flatMap(c =>
        this.messages.filter(m => m.channel === c.id && !m.thread).slice(-historyLimit),
      );
      remember(this.cacheKey, { state: this.state, messages });
    }, 120);
  }
  markThreadSeen(rootSeq: number, seq: number) {
    if (seq <= (this.threadSeen[rootSeq] ?? 0)) return;
    this.threadSeen = { ...this.threadSeen, [rootSeq]: seq };
    remember(this.cacheKey + ":threads", this.threadSeen);
  }
  isThreadUnread(message: Message) {
    const summary = message.threadSummary;
    if (!summary || summary.authors[0] === this.user) return false;
    const seen = this.threadSeen[message.seq] ?? this.channel?.read ?? 0;
    return summary.lastSeq > seen;
  }
  private receive(data: Sync | Presence | Joined | Signal | ArtifactChange) {
    if (data.type === "artifact-data") {
      for (const notify of this.artifactChanges) notify(data.scope);
      return;
    }
    if (data.type === "joined") return this.voice.joined(data);
    if (data.type === "signal") return this.voice.signal(data);
    if (data.type === "presence") {
      if (data.now) this.clockOffset = data.now - Date.now();
      if (data.progress) this.state = { ...this.state, progress: data.progress };
      this.presence = data;
      this.voice.update(data.huddles[this.voice.channel]);
      return;
    }
    if (data.state.me !== this.user) return;
    const before = this.state;
    // Preserve text selection and rendered Markdown on ordinary chat and read updates.
    if (JSON.stringify(before.members) === JSON.stringify(data.state.members)) data.state.members = before.members;
    if (JSON.stringify(before.emoji) === JSON.stringify(data.state.emoji)) data.state.emoji = before.emoji;
    // Pages redraw their list elements only when a list changed.
    if (JSON.stringify(before.trip) === JSON.stringify(data.state.trip)) data.state.trip = before.trip;
    this.state = data.state;
    // Refresh attributed values after a gap in the socket or a profile change.
    if (data.type === "sync" || before.members !== data.state.members) {
      for (const notify of this.artifactChanges) notify();
    }
    if (data.reset) {
      this.end = [];
      this.threadLoaded = [];
      this.threadEnd = [];
    }
    if (data.messages.length || data.reset) {
      const removed = new Set(data.messages.filter(m => m.deleted).map(m => m.seq));
      if (this.notification && (data.reset || removed.has(this.notification.seq))) this.notification = null;
      if (removed.size && this.outgoing.length) {
        this.outgoing = this.outgoing.map(item => item.message.quote && removed.has(item.message.quote.seq)
          ? { ...item, message: { ...item.message, quote: null } }
          : item);
      }
      this.messages = data.reset
        ? mergeMessages([], data.messages)
        : mergeMessages(this.messages, data.messages, before.seq);
    }
    if (data.messages.length) {
      this.outgoing = this.outgoing.filter(
        o => !data.messages.some(m => m.author === this.user && m.clientId === o.message.clientId),
      );
    }
    if (data.type === "sync" && data.messages.length) {
      let seenChanged = false;
      const nextSeen = { ...this.threadSeen };
      for (const message of data.messages) {
        const summary = message.threadSummary;
        if (!summary || summary.authors[0] === this.user || nextSeen[message.seq] !== undefined) continue;
        const channel = this.channels.find(c => c.id === message.channel);
        if (channel && summary.lastSeq > channel.read) {
          nextSeen[message.seq] = channel.read;
          seenChanged = true;
        }
      }
      if (seenChanged) {
        this.threadSeen = nextSeen;
        remember(this.cacheKey + ":threads", this.threadSeen);
      }
    }
    if (data.type === "change") {
      let seenChanged = false;
      const nextSeen = { ...this.threadSeen };
      for (const message of data.messages) {
        if (message.seq <= before.seq) continue;
        // Anchor unread tracking before channel.read advances while a thread stays collapsed.
        if (message.thread && !message.deleted && message.author !== this.user && nextSeen[message.thread] === undefined) {
          nextSeen[message.thread] = before.seq;
          seenChanged = true;
        }
        const channel = this.channels.find(c => c.id === message.channel);
        const threadContext = message.thread
          ? {
              rootAuthor:
                data.messages.find(m => m.seq === message.thread)?.author ??
                this.messages.find(m => m.seq === message.thread)?.author,
              participated: this.messages.some(m => m.thread === message.thread && !m.deleted && m.author === this.user),
            }
          : undefined;
        if (channel && shouldNotify(this.state.preferences, channel, message, this.me, undefined, threadContext)) {
          if (this.state.preferences.sound) alertMessage();
          const otherChannel = channel.id !== this.channelId;
          const showToast = otherChannel;
          if (otherChannel || document.hidden || !document.hasFocus()) {
            const notified = notifyInTab(this, channel, message, showToast);
            if (showToast && !notified) this.notification = message;
          }
        }
      }
      if (seenChanged) {
        this.threadSeen = nextSeen;
        remember(this.cacheKey + ":threads", this.threadSeen);
      }
      const first = this.pages[0];
      if (
        first &&
        !before.artifacts.some(a => a.channel === this.channelId) &&
        matchMedia("(min-width: 1050px)").matches
      )
        this.openPage(first);
    }
    this.connected = true;
    this.disconnected = false;
    this.failureCount = 0;
    this.cache();
  }
  private connectionLost() {
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    this.voice.disconnected();
    this.presence = { ...this.presence, huddles: {} };
    this.connected = false;
    this.disconnected = true;
  }
  connect = () => {
    clearTimeout(this.retry);
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return;
    // Focus or an online event can replace a closing socket before its close event arrives.
    if (this.connected) this.connectionLost();
    const url = new URL(this.base + "/socket", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("since", String(this.state.seq));
    url.searchParams.set("artifacts", "1");
    const socket = new WebSocket(url);
    this.socket = socket;
    this.expectReply(socket, 15000);
    socket.onmessage = event => {
      if (this.socket !== socket) return;
      clearTimeout(this.timeout);
      if (event.data !== "pong") {
        let data: Sync | Presence | Joined | Signal | ArtifactChange;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        this.receive(data);
        if (data.type === "sync") {
          this.voice.reconnect();
          this.resume();
        }
      }
    };
    socket.onclose = e => {
      if (this.socket !== socket) return;
      this.connectionLost();
      if (e.code === 4001) {
        forget();
        location.replace("/");
        return;
      }
      this.retry = setTimeout(this.connect, Math.min(15000, 400 * 2 ** this.failureCount++));
    };
  };
  // A phone can wake with an apparently open socket whose network is gone.
  private expectReply(socket: WebSocket, ms: number) {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      if (this.socket !== socket) return;
      this.connectionLost();
      socket.close();
      this.connect();
    }, ms);
  }
  private checkConnection = () => {
    const socket = this.socket;
    if (socket?.readyState === WebSocket.OPEN && this.connected) {
      socket.send("ping");
      this.expectReply(socket, 6000);
    } else this.connect();
  };
  resume = () => {
    clearInterval(this.heartbeat);
    if (this.connected && this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(document.hidden ? "hidden" : "visible");
    if (document.hidden && !this.voice.channel) {
      if (this.connected) clearTimeout(this.timeout);
      return;
    }
    this.failureCount = 0;
    this.checkConnection();
    // Keep pinging even in busy channels. Push suppression relies on a recent ping.
    if (this.connected) this.heartbeat = setInterval(this.checkConnection, 25000);
  };
  destroy() {
    this.voice.reset();
    clearTimeout(this.retry);
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    clearTimeout(this.save);
    clearTimeout(this.bannerTimeout);
    const socket = this.socket;
    this.socket = undefined;
    this.connected = false;
    socket?.close();
  }

  async read(channel: Channel) {
    if (!channel.unread || document.hidden || !this.connected || (this.lastRead.get(channel.id) ?? 0) >= channel.last)
      return;
    this.lastRead.set(channel.id, channel.last);
    try {
      await this.call("read", { channel: channel.id, seq: channel.last });
    } catch {
      this.lastRead.delete(channel.id);
    }
  }
  async older(channel: string, before: number) {
    const older = await this.call<Message[]>(`history?channel=${encodeURIComponent(channel)}&before=${before}`);
    this.messages = mergeMessages(older, this.messages);
    if (older.length < historyLimit && !this.end.includes(channel)) this.end = [...this.end, channel];
  }
  async loadThread(channel: string, thread: number, before?: number) {
    const query = `history?channel=${encodeURIComponent(channel)}&thread=${thread}${before ? `&before=${before}` : ""}`;
    const loaded = await this.call<Message[]>(query);
    this.messages = mergeMessages(loaded, this.messages);
    if (!this.threadLoaded.includes(thread)) this.threadLoaded = [...this.threadLoaded, thread];
    if (loaded.length < historyLimit && !this.threadEnd.includes(thread)) this.threadEnd = [...this.threadEnd, thread];
  }
  send(text: string, files: File[], reply?: Quote, thread?: number) {
    const message: Message = {
      seq: --this.tempSeq,
      clientId: crypto.randomUUID(),
      channel: this.channelId,
      text,
      author: this.user,
      origin: "human",
      at: Date.now(),
      deleted: false,
      edited: null,
      reactions: {},
      card: null,
      files: files.map(f => ({ key: "", name: f.name, type: f.type, size: f.size })),
      quote: reply ?? null,
      ...(thread && { thread }),
    };
    const item = { message, files };
    this.outgoing = [...this.outgoing, item];
    void this.retrySend(item);
  }
  discard(id: string) {
    this.outgoing = this.outgoing.filter(o => o.message.clientId !== id);
  }
  async retrySend(item: Outgoing) {
    const { files, message } = item;
    const data = {
      channel: message.channel,
      text: message.text,
      clientId: message.clientId,
      reply: message.quote?.seq,
      ...(message.thread && { thread: message.thread }),
    };
    const update = (error?: string) => {
      this.outgoing = this.outgoing.map(o => (o.message.clientId === message.clientId ? { ...o, error } : o));
    };
    update();
    try {
      let form: FormData | undefined;
      if (files.length) {
        form = new FormData();
        form.set("data", JSON.stringify(data));
        for (const file of files) form.append("file", file);
      }
      const result = await this.call<Message>("messages", form ?? data);
      // The socket may already have reconciled it, or delivered an edit since the response.
      if (!this.messages.some(m => m.seq === result.seq)) this.messages = mergeMessages(this.messages, [result]);
      this.discard(message.clientId);
    } catch (error) {
      update(errorText(error));
    }
  }
}
