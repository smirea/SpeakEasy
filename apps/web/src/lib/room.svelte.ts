import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
  channelForPath,
  channelPath,
  defaultPreferences,
  hasSpaceSlug,
  historyLimit,
  htmlKeys,
  isAdmin,
  findItem,
  itinerary,
  itemRefs,
  placeNow,
  mergeMessages,
  messagePath,
  movePlan,
  newItems,
  orderLists,
  patchPreferences,
  photoUrl,
  pollMembers,
  withPollTaps,
  type Polls,
  type PollTap,
  shouldNotify,
  typingIdleMs,
  typingRefreshMs,
  type Artifact,
  type Channel,
  type DistanceUnit,
  type Entry,
  type Proposed,
  type Member,
  type Preferences,
  type PreferencesPatch,
  type Joined,
  type ListItem,
  type ListLayout,
  type Plan,
  type PlanPatch,
  type Rates,
  type TemperatureUnit,
  type TimeFormat,
  type VoteLevel,
  type Signal,
  type Message,
  type Presence,
  type Quote,
  type Session,
  type Space,
  type State,
  allItems,
  planNotes,
  type Trip,
  type Sync,
  type Typing,
  type TypingRequest,
} from "@repo/shared";
import { cached, errorText, Failure, forget, onForget, remember, request } from "./api.ts";
import { Folds } from "./folds.svelte.ts";
import { Voice } from "./huddle.svelte.ts";
import { announce } from "./notifications.ts";
import { forgetSpace, pageCopyUrl, pageText, savePages, savesData } from "./offline.ts";
import { preview } from "./preview.svelte.ts";

export type Outgoing = {
  message: Message;
  files: File[];
  error?: string;
  /** Never reached the server, so it goes out by itself once there is a connection. */
  waiting?: boolean;
};
type Saved = { state: State; messages: Message[]; rates?: Rates | null };
type ListResults = { results: { list?: string; item?: string; plan?: string; undo?: string }[] };
export type UndoToast = { id: number; text: string; token?: string };
export type ListOp = { op: string; [field: string]: unknown };
/** Stands for the itinerary where a page has its ID. */
const itineraryTab = "itinerary";
/** What to put on the itinerary: something waiting for a date, or something new. */
export type Planning = { item?: string; date?: string };


const emptyMessages: Message[] = [];
const emptyThreads = new Map<number, Message[]>();
const emptyOutgoing: Outgoing[] = [];
const emptyArtifacts: Artifact[] = [];
const emptyTyping: Typing[] = [];
const ratesFreshMs = 3600_000;
const roomPoolLimit = 8;
const preloadDelayMs = 4000;
const preloadedThreads = 30;
const preloadedVisuals = 30;
const resendDelayMs = 5000;

function sameJson(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function preserveList<T extends { id: string }>(prev: T[], next: T[]) {
  if (!prev.length && !next.length) return prev;
  const byId = new Map(prev.map(item => [item.id, item]));
  let allSame = prev.length === next.length;
  const merged = next.map((item, i) => {
    const old = byId.get(item.id);
    if (old && sameJson(old, item)) {
      if (prev[i] !== old) allSame = false;
      return old;
    }
    allSame = false;
    return item;
  });
  return allSame ? prev : merged;
}

function sameMessageList(a: Message[] | undefined, b: Message[]) {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameThreadMap(a: Map<number, Message[]> | undefined, b: Map<number, Message[]>) {
  if (!a || a.size !== b.size) return false;
  for (const [thread, list] of b) {
    if (!sameMessageList(a.get(thread), list)) return false;
  }
  return true;
}

const roomPool = new Map<string, Room>();

export function acquireRoom(space: Space, user: string, role: () => Session["role"]) {
  const key = `${user}:${space.id}`;
  const existing = roomPool.get(key);
  if (existing) {
    roomPool.delete(key);
    roomPool.set(key, existing);
    existing.space = space;
    existing.role = role;
    return existing;
  }
  const room = new Room(space, user, role);
  roomPool.set(key, room);
  if (roomPool.size > roomPoolLimit) {
    for (const [candidateKey, candidate] of roomPool) {
      if (candidateKey === key || candidate.active) continue;
      roomPool.delete(candidateKey);
      candidate.destroy();
      if (roomPool.size <= roomPoolLimit) break;
    }
  }
  return room;
}

export function suspendAllRooms() {
  for (const room of roomPool.values()) room.suspend();
}

export function destroyAllRooms() {
  const rooms = [...roomPool.values()];
  roomPool.clear();
  for (const room of rooms) room.destroy();
}

onForget(destroyAllRooms);

export class Room {
  readonly base: string;
  private readonly cacheKey: string;
  readonly folds: Folds;
  private readonly poolKey: string;
  private socket?: WebSocket;
  private retry?: ReturnType<typeof setTimeout>;
  private timeout?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private save?: ReturnType<typeof setTimeout>;
  private preloading?: ReturnType<typeof setTimeout>;
  private resending?: ReturnType<typeof setTimeout>;
  private pendingSave = false;
  private failureCount = 0;
  private tempSeq = 0;
  private lastRead = new Map<string, number>();
  private bannerTimeout?: ReturnType<typeof setTimeout>;
  private undoTimeout?: ReturnType<typeof setTimeout>;
  private undoSeq = 0;
  private undoRemaining = 3000;
  private undoStarted = 0;
  private undoRestore?: (results: ListResults) => void;
  private undoAction?: () => Promise<unknown> | void;
  private ratesRequested = false;
  private listWrites: Promise<unknown> = Promise.resolve();
  // The lists as the server last sent them, without the taps shown ahead of its answer.
  private listsSaved: Trip | undefined;
  /** The same for polls, and the taps still on their way. */
  private pollsSaved: Polls | undefined;
  private pollTaps: PollTap[] = [];
  private pollWrites: Promise<unknown> = Promise.resolve();
  /** A change to something confirmed, waiting for a deliberate yes. */
  locked = $state.raw<{ notice: string; removes: boolean; answer: (yes: boolean) => void; propose?: () => void }>();
  planning = $state.raw<Planning>();
  private now = $state(Date.now());
  private listOrder?: string[];
  private listsSeen = 0;
  private restoredChannel = "";
  private stopEffects?: () => void;
  private typingState?: { channel: string; thread?: number; reply?: number; sentAt: number };
  private typingTimer?: ReturnType<typeof setTimeout>;

  private timelines = new SvelteMap<string, Message[]>();
  private channelThreadMaps = new SvelteMap<string, Map<number, Message[]>>();
  private channelOutgoings = new SvelteMap<string, Outgoing[]>();
  private threadOutgoings = new SvelteMap<string, Outgoing[]>();
  private fetchedMessages = new SvelteMap<number, Message | null>();
  private messageFetches = new Map<number, Promise<Message | null>>();

  space = $state.raw<Space>(null as unknown as Space);
  active = $state(false);
  private lastChannelId = $state("");
  private lastListId = $state("");
  /** The newest item each list held when this person last had it open. */
  listsLooked = $state.raw<Record<string, number>>({});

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
    polls: {},
  });
  presence = $state.raw<Presence>({ type: "presence", online: [], huddles: {}, activity: {}, typing: [] });
  clockOffset = $state(0);
  readonly voice = new Voice(this);
  sendVoice(data: string | Blob) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(data);
  }
  connected = $state(false);
  disconnected = $state(false);
  notice = $state("");
  undo = $state.raw<UndoToast | null>(null);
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
  pendingMessage = $state<number | null>(null);
  rates = $state.raw<Rates | null>(null);

  channels = $derived(this.state.channels);
  /** Who is here now. `everyone` also has those who left, for the names on what they wrote. */
  members = $derived(this.state.members.filter(m => !m.removed));
  everyone = $derived(this.state.members);
  emoji = $derived(this.state.emoji);
  channelMap = $derived(new Map(this.channels.map(c => [c.id, c])));
  /** By the names they had before too, so what was written then still leads there. A current name wins. */
  channelByName = $derived.by(() => {
    const named = this.channels.filter(c => !c.dm);
    return new Map([...named.flatMap(c => (c.aliases ?? []).map(alias => [alias, c] as const)), ...named.map(c => [c.name, c] as const)]);
  });
  memberMap = $derived(new Map(this.everyone.map(m => [m.id, m])));
  messageMap = $derived(new Map(this.messages.map(m => [m.seq, m])));
  memberByHandle = $derived.by(() => {
    const map = new Map<string, Member>();
    for (const m of this.everyone) {
      map.set(m.handle, m);
      if (m.aliases) {
        for (const alias of m.aliases) map.set(alias, m);
      }
    }
    return map;
  });
  emojiMap = $derived(new Map(this.emoji.map(e => [e.name, e])));
  integrationMap = $derived(new Map(this.state.integrations.map(i => [i.agent, i])));
  artifactsByChannel = $derived.by(() => {
    const grouped = new Map<string, Artifact[]>();
    for (const artifact of this.state.artifacts) {
      let list = grouped.get(artifact.channel);
      if (!list) {
        list = [];
        grouped.set(artifact.channel, list);
      }
      list.push(artifact);
    }
    return grouped;
  });

  me = $derived(this.member(this.state.me));
  /** May change the workspace itself, remove people and delete what others made. */
  get admin() {
    return isAdmin(this.space, this.user, this.role());
  }
  private urlMatchesSpace = $derived.by(() => {
    const slug = page.params.workspace;
    if (slug) return hasSpaceSlug(this.space, slug);
    const legacy = page.url.searchParams.get("w");
    return !legacy || legacy === this.space.id;
  });
  /** The channel someone was in before they went to a view that isn't one. */
  lastChannel = $derived.by(() => {
    const last = this.lastChannelId || cached<string>(this.cacheKey + ":channel");
    return (last ? this.channelMap.get(last) : undefined) ?? this.channels[0];
  });
  // Only mount the conversation when its channel is present. A link can arrive
  // before the first sync, or before a newly created channel is in the cache.
  channel = $derived.by(() => {
    if (this.active && this.urlMatchesSpace) {
      const name = page.params.room;
      if (name) return channelForPath(name, this.channels, this.everyone);
      const legacy = page.url.searchParams.get("c");
      if (legacy) return this.channelMap.get(legacy);
    }
    return this.lastChannel;
  });
  channelId = $derived(this.channel?.id ?? "");
  timeline = $derived(this.channelId ? this.channelTimeline(this.channelId) : emptyMessages);
  threads = $derived(this.channelId ? this.channelThreads(this.channelId) : emptyThreads);
  progress = $derived(Map.groupBy(this.state.progress ?? [], p => p.reply));
  threadProgress = $derived(Map.groupBy((this.state.progress ?? []).filter(p => p.thread), p => p.thread!));
  channelTypingMap = $derived.by(() => {
    const grouped = new Map<string, Typing[]>();
    for (const entry of this.presence.typing ?? emptyTyping) {
      if (entry.thread || entry.member === this.user) continue;
      let list = grouped.get(entry.channel);
      if (!list) {
        list = [];
        grouped.set(entry.channel, list);
      }
      list.push(entry);
    }
    return grouped;
  });
  threadTypingMap = $derived.by(() => {
    const grouped = new Map<string, Typing[]>();
    for (const entry of this.presence.typing ?? emptyTyping) {
      if (!entry.thread || entry.member === this.user) continue;
      const key = `${entry.channel}:${entry.thread}`;
      let list = grouped.get(key);
      if (!list) {
        list = [];
        grouped.set(key, list);
      }
      list.push(entry);
    }
    return grouped;
  });
  pages = $derived(this.channelId ? (this.artifactsByChannel.get(this.channelId) ?? emptyArtifacts) : emptyArtifacts);
  page = $derived(this.pages.find(p => p.id === this.pageId) ?? this.pages[0]);
  unread = $derived(this.channels.reduce((n, c) => c.unread + n, 0));
  trip = $derived(this.state.trip);
  /** The itinerary is a tab beside a channel, like its pages. */
  showsItinerary = $derived(this.showPages && this.pageId === itineraryTab && !!this.trip);
  /** What to bring into view on the itinerary. A new object goes there again. */
  itineraryGoal = $state.raw<{ item: string }>();
  // A state saved before polls existed has none.
  polls = $derived(this.state.polls ?? {});
  /** The item whose details are open, and which of its plans they are about. */
  shown = $state("");
  shownPlan = $state("");
  currency = $derived(this.state.preferences.currency ?? "");
  distance = $derived(this.state.preferences.distance ?? "");
  temperature = $derived(this.state.preferences.temperature ?? "");
  timeFormat = $derived(this.state.preferences.timeFormat ?? "");
  // No channel path starts with "-", so that segment holds the views that aren't conversations. The itinerary's only leads to the last one.
  listsRoute = $derived(this.active && this.urlMatchesSpace ? /^-\/lists(?:\/([a-f0-9]{16}))?\/?$/.exec(page.params.room ?? "") : null);
  itineraryRoute = $derived(this.active && this.urlMatchesSpace ? /^-\/itinerary(?:\/([a-f0-9]{16}))?\/?$/.exec(page.params.room ?? "") : null);
  itinerary = $derived(this.trip ? itinerary(this.trip) : undefined);
  /** The day and time where the trip is, not where this person is. */
  there = $derived(placeNow(this.itinerary, this.now));
  today = $derived(this.there.date);
  /** The list or item a link points at. */
  listTarget = $derived(this.listsRoute?.[1] ?? "");
  /** The list on screen: the one a link points at, or the one last open. */
  list = $derived(
    this.trip?.lists.find(list => list.id === this.listTarget || list.items.some(item => item.id === this.listTarget)) ??
      this.trip?.lists.find(list => list.id === this.lastListId) ??
      this.trip?.lists[0],
  );
  listItem = $derived(this.trip?.lists.flatMap(list => list.items).find(item => item.id === this.listTarget));
  listSource = $derived(this.state.artifacts.find(a => a.id === this.listItem?.source));
  private unseenItems = $derived(this.trip ? newItems(this.trip, this.state.me) : []);
  /** What others added to lists this person hasn't opened since. */
  newItems = $derived(this.unseenItems.filter(({ item, list }) => item.n > (this.listsLooked[list.id] ?? 0)));

  constructor(
    space: Space,
    readonly user: string,
    public role: () => Session["role"],
  ) {
    this.space = space;
    this.base = `/api/w/${space.id}`;
    this.poolKey = `${user}:${space.id}`;
    this.cacheKey = `room:${this.poolKey}`;
    this.folds = new Folds(this.cacheKey + ":folds");
    const saved = cached<Saved>(this.cacheKey);
    if (saved?.state?.me === user) {
      // One saved before a preference existed lacks it until the first sync.
      this.state = { ...saved.state, preferences: { ...defaultPreferences, ...saved.state.preferences } };
      this.listsSaved = saved.state.trip;
      this.pollsSaved = saved.state.polls;
      this.setMessages(saved.messages);
      if (saved.rates) this.rates = saved.rates;
    }
    this.lastChannelId = cached<string>(this.cacheKey + ":channel") ?? "";
    this.lastListId = cached<string>(this.cacheKey + ":list") ?? "";
    this.listsLooked = cached<Record<string, number>>(this.cacheKey + ":lists-looked") ?? {};
    this.threadSeen = cached<Record<number, number>>(this.cacheKey + ":threads") ?? {};

    this.stopEffects = $effect.root(() => {
      $effect.pre(() => {
        if (!this.active || !this.channelId) return;
        const id = this.channelId;
        this.lastChannelId = id;
        preview.current = null;
        if (this.restoredChannel !== id) {
          this.restoredChannel = id;
          this.restorePage();
        }
        remember(this.cacheKey + ":channel", id);
      });
      $effect.pre(() => {
        const id = this.listsRoute && this.list?.id;
        if (!id || id === this.lastListId) return;
        this.lastListId = id;
        remember(this.cacheKey + ":list", id);
      });
      $effect(() => {
        if (!this.connected || this.ratesRequested) return;
        if (this.rates && Date.now() - this.rates.at < ratesFreshMs) {
          this.ratesRequested = true;
          return;
        }
        this.ratesRequested = true;
        // Without rates, prices show as entered. A failed load is tried again on the next connection.
        this.call<Rates | null>("rates", undefined, "GET", "default")
          .catch(() => null)
          .then(rates => {
            if (rates) {
              this.rates = rates;
              this.cache();
            }
            this.ratesRequested = !!rates;
          });
      });
      $effect(() => {
        if (!this.active || !this.urlMatchesSpace || page.url.hash) return;
        const item = page.url.searchParams.get("item"), target = item ?? page.url.searchParams.get("list");
        if (target && /^[a-f0-9]{16}$/.test(target)) {
          if (this.trip && !item) return void goto(this.listsPath(target), { replace: true });
          const linked = item && findItem(this.trip, item)?.item;
          if (linked) this.open(linked);
          else if (this.trip) this.toast("This was removed.");
          // A cached state from before the lists were switched on catches up on the first sync.
          else if (!this.connected) return;
          else this.toast("Lists are off in this workspace.");
        }
        const planned = page.url.searchParams.get("itinerary") ?? (this.itineraryRoute && (this.itineraryRoute[1] ?? ""));
        if (planned !== null) {
          // It opens beside a channel, so from anywhere else this goes to the last one first.
          if ((this.listsRoute || this.itineraryRoute) && this.lastChannel)
            return void goto(this.path(this.lastChannel) + this.itineraryPath(planned), { replace: true });
          if (!this.channel) return;
          if (this.trip) this.openItinerary(planned);
          else if (!this.connected) return;
          else this.toast("The itinerary is off in this workspace.");
        }
        if (this.listsRoute) {
          const path = this.listsPath(this.listsRoute[1] ?? "");
          if (page.url.pathname !== path || page.url.search) void goto(path, { replace: true, reset: false });
          return;
        }
        if (!this.channel) return;
        const threadParam = Number(page.url.searchParams.get("thread"));
        if (Number.isInteger(threadParam) && threadParam > 0) this.pendingThread = threadParam;
        const msgParam = Number(page.url.searchParams.get("m"));
        if (Number.isInteger(msgParam) && msgParam > 0) this.pendingMessage = msgParam;
        const id = page.url.searchParams.get("page");
        if (id) {
          const targetPage = this.pages.find(p => p.id === id);
          if (targetPage) this.openPage(targetPage);
          // A copied link can reach a stale channel cache before the first sync.
          else if (!this.connected) return;
          else this.toast("Page unavailable in this channel.");
        }
        const path = this.path(this.channel);
        if (page.url.pathname !== path || page.url.search)
          void goto(path, { replace: true, reset: false });
      });
    });
  }

  private setMessages(next: Message[]) {
    this.messages = next;
    untrack(() => {
      const nextTimelines = new Map<string, Message[]>();
      const nextThreads = new Map<string, Map<number, Message[]>>();
      for (const m of next) {
        if (m.thread) {
          let byThread = nextThreads.get(m.channel);
          if (!byThread) {
            byThread = new Map();
            nextThreads.set(m.channel, byThread);
          }
          let replies = byThread.get(m.thread);
          if (!replies) {
            replies = [];
            byThread.set(m.thread, replies);
          }
          replies.push(m);
        } else {
          let list = nextTimelines.get(m.channel);
          if (!list) {
            list = [];
            nextTimelines.set(m.channel, list);
          }
          list.push(m);
        }
      }
      for (const [ch, list] of nextTimelines) {
        if (!sameMessageList(this.timelines.get(ch), list)) this.timelines.set(ch, list);
      }
      for (const ch of this.timelines.keys()) {
        if (!nextTimelines.has(ch)) this.timelines.delete(ch);
      }
      for (const [ch, map] of nextThreads) {
        if (!sameThreadMap(this.channelThreadMaps.get(ch), map)) this.channelThreadMaps.set(ch, map);
      }
      for (const ch of this.channelThreadMaps.keys()) {
        if (!nextThreads.has(ch)) this.channelThreadMaps.delete(ch);
      }
    });
  }

  private setOutgoing(next: Outgoing[]) {
    this.outgoing = next;
    untrack(() => {
      const byChannel = new Map<string, Outgoing[]>();
      const byThread = new Map<string, Outgoing[]>();
      for (const item of next) {
        if (item.message.thread) {
          const key = `${item.message.channel}:${item.message.thread}`;
          let list = byThread.get(key);
          if (!list) {
            list = [];
            byThread.set(key, list);
          }
          list.push(item);
        } else {
          let list = byChannel.get(item.message.channel);
          if (!list) {
            list = [];
            byChannel.set(item.message.channel, list);
          }
          list.push(item);
        }
      }
      for (const [ch, list] of byChannel) this.channelOutgoings.set(ch, list);
      for (const ch of this.channelOutgoings.keys()) {
        if (!byChannel.has(ch)) this.channelOutgoings.delete(ch);
      }
      for (const [key, list] of byThread) this.threadOutgoings.set(key, list);
      for (const key of this.threadOutgoings.keys()) {
        if (!byThread.has(key)) this.threadOutgoings.delete(key);
      }
    });
  }

  channelById(id: string) {
    return this.channelMap.get(id);
  }
  channelTimeline(channelId: string) {
    return this.timelines.get(channelId) ?? emptyMessages;
  }
  channelThreads(channelId: string) {
    return this.channelThreadMaps.get(channelId) ?? emptyThreads;
  }
  outgoingForChannel(channelId: string) {
    return this.channelOutgoings.get(channelId) ?? emptyOutgoing;
  }
  outgoingForThread(channelId: string, thread: number) {
    return this.threadOutgoings.get(`${channelId}:${thread}`) ?? emptyOutgoing;
  }
  pagesForChannel(channelId: string) {
    return this.artifactsByChannel.get(channelId) ?? emptyArtifacts;
  }
  typingForChannel(channelId: string) {
    return this.channelTypingMap.get(channelId) ?? emptyTyping;
  }
  typingForThread(channelId: string, thread: number) {
    return this.threadTypingMap.get(`${channelId}:${thread}`) ?? emptyTyping;
  }
  private sendTypingPayload(payload: TypingRequest) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
  }
  notifyTyping(channel: string, thread?: number, reply?: number) {
    if (!this.active || !this.connected || document.hidden || this.socket?.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    const prev = this.typingState;
    const sameScope = prev && prev.channel === channel && prev.thread === thread && prev.reply === reply;
    clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.stopTyping(channel, thread), typingIdleMs);
    if (sameScope && now - prev.sentAt < typingRefreshMs) return;
    this.typingState = { channel, thread, reply, sentAt: now };
    this.sendTypingPayload({ type: "typing", channel, ...(thread && { thread }), ...(reply && { reply }) });
  }
  updateTypingReply(channel: string, thread: number | undefined, reply: number | undefined) {
    const prev = this.typingState;
    if (!prev || prev.channel !== channel || prev.thread !== thread || prev.reply === reply) return;
    this.notifyTyping(channel, thread, reply);
  }
  stopTyping(channel?: string, thread?: number) {
    const prev = this.typingState;
    if (!prev) return;
    if (channel !== undefined && (prev.channel !== channel || prev.thread !== thread)) return;
    clearTimeout(this.typingTimer);
    this.typingTimer = undefined;
    this.typingState = undefined;
    this.sendTypingPayload({ type: "typing-stop" });
  }

  setActive(active: boolean, space?: Space, role?: () => Session["role"]) {
    if (space) this.space = space;
    if (role) this.role = role;
    if (active) {
      remember("workspace", this.space.id);
      if (!this.active) this.active = true;
      const id = this.channelId;
      if (id && this.restoredChannel !== id) {
        this.restoredChannel = id;
        this.lastChannelId = id;
        this.restorePage();
      }
    } else if (this.active) {
      this.active = false;
    }
  }

  activate(space: Space, role: () => Session["role"]) {
    this.setActive(true, space, role);
    this.resume();
  }

  deactivate() {
    this.stopTyping();
    this.active = false;
    this.flushCache();
    if (this.voice.channel) void this.voice.leave();
    clearInterval(this.heartbeat);
    if (this.connected && this.socket?.readyState === WebSocket.OPEN) {
      clearTimeout(this.timeout);
      this.socket.send("background");
    }
  }

  path(channel: Channel) {
    return channelPath(this.space.slug, channel, this.everyone);
  }
  messagePath(message: Pick<Message, "seq" | "channel" | "thread">) {
    if (message.seq <= 0) return "";
    const channel = this.channelById(message.channel);
    if (!channel) return "";
    return messagePath(this.space.slug, channel, this.everyone, message.seq, message.thread);
  }
  messageUrl(message: Pick<Message, "seq" | "channel" | "thread">) {
    const path = this.messagePath(message);
    return path ? location.origin + path : "";
  }
  resolveMessage(seq: number): Message | null | undefined {
    return this.messageMap.get(seq) ?? this.fetchedMessages.get(seq);
  }
  fetchMessage(seq: number): Promise<Message | null> {
    const loaded = this.messageMap.get(seq);
    if (loaded) return Promise.resolve(loaded);
    if (this.fetchedMessages.has(seq)) return Promise.resolve(this.fetchedMessages.get(seq) ?? null);
    const pending = this.messageFetches.get(seq);
    if (pending) return pending;
    const requestPromise = this.call<Message>(`message?seq=${seq}`, undefined, "GET", "default")
      .then(message => {
        this.fetchedMessages.set(seq, message);
        return message;
      })
      .catch(error => {
        if (error instanceof Failure && error.status === 404) this.fetchedMessages.set(seq, null);
        return null;
      })
      .finally(() => {
        this.messageFetches.delete(seq);
      });
    this.messageFetches.set(seq, requestPromise);
    return requestPromise;
  }
  openMessage(target: { seq: number; thread?: number; channelId?: string; path?: string }) {
    if (target.channelId && target.channelId === this.channelId) {
      this.pendingThread = target.thread ?? null;
      this.pendingMessage = target.seq;
      return;
    }
    const channel = target.channelId ? this.channelById(target.channelId) : undefined;
    if (channel) {
      void goto(messagePath(this.space.slug, channel, this.everyone, target.seq, target.thread));
      return;
    }
    if (target.path) void goto(target.path);
  }
  listsPath(target = "") {
    return `/${encodeURIComponent(this.space.slug)}/-/lists${target && "/" + target}`;
  }
  /** Relative, so it opens beside the channel someone is in. */
  itineraryPath(target = "") {
    return `?itinerary${target && "=" + target}`;
  }
  member(id: string): Member {
    return this.memberMap.get(id) ?? { id, name: "Member", handle: "member", kind: "human" };
  }
  agentStatus(id: string) {
    const info = this.integrationMap.get(id);
    if (info?.paused) return { label: "Paused", reason: "is paused" };
    if (info?.needsToken) return { label: "Not connected", reason: "hasn’t been connected yet" };
    if (info && !info.connected) return { label: "On demand", reason: "only replies when its owner runs it" };
    if (info && info.used >= info.budget) return { label: "Daily limit", reason: "has reached the daily wake limit" };
    if (info?.lastError) return { label: "Retrying", reason: "couldn’t receive the message and will retry" };
    if (info?.connected) return { label: "Connected", online: true };
    return { label: "Not connected", reason: "hasn’t been connected yet" };
  }
  contentUrl = (key: string) => `${this.base}/document?key=${encodeURIComponent(key)}`;
  fileUrl = (key: string) => `${this.base}/file?key=${encodeURIComponent(key)}`;
  /** The address of an item's or a page's picture. A cover is kept for reading without a connection. */
  photo = (source: string, cover = false) =>
    photoUrl(source, key => this.fileUrl(key) + (cover ? "&cover" : ""), url => `${this.base}/preview-image?url=${encodeURIComponent(url)}${cover ? "&cover" : ""}`);
  /** Covers of everything on the lists and the itinerary, so they are there without a connection. */
  private preloadPhotos() {
    for (const { photo } of [...(this.trip?.lists.flatMap(list => list.items) ?? []), ...(this.trip?.unlisted ?? [])])
      if (photo) Object.assign(new Image(), { fetchPriority: "low", src: this.photo(photo, true) });
    // Tickets and boarding passes have to open where there is no signal. The service worker keeps what it sees.
    for (const item of this.trip ? allItems(this.trip) : []) for (const { file, message } of this.refs(item.item))
      for (const { key } of file ? [file] : message?.files ?? []) void fetch(this.photo(`file:${key}`, true), { priority: "low" }).catch(() => {});
  }
  call<T = unknown>(path: string, body?: unknown, method?: string, cache: RequestCache = "no-store") {
    return request<T>(this.base + "/" + path, body, method, {}, cache);
  }
  private prefWrites: Promise<unknown> = Promise.resolve();
  private prefPending = 0;
  private prefSaved: Preferences = defaultPreferences;

  updatePreferences(changes: PreferencesPatch): Promise<void> {
    if (this.prefPending === 0) this.prefSaved = this.state.preferences;
    this.prefPending++;
    this.state = { ...this.state, preferences: patchPreferences(this.state.preferences, changes) };
    this.cache();
    const write = this.prefWrites
      .catch(() => {})
      .then(async () => {
        await this.call("preferences", changes);
        this.prefSaved = patchPreferences(this.prefSaved, changes);
      })
      .finally(() => {
        this.prefPending = Math.max(0, this.prefPending - 1);
        if (this.prefPending === 0 && !sameJson(this.state.preferences, this.prefSaved)) {
          this.state = { ...this.state, preferences: this.prefSaved };
          this.cache();
        }
      });
    this.prefWrites = write.catch(() => {});
    return write;
  }
  toggleUnitPreference(kind: "currency" | "distance" | "temperature" | "timeFormat", code: string) {
    const next = this[kind] === code ? "" : code;
    const patch: PreferencesPatch =
      kind === "currency"
        ? { currency: next }
        : kind === "distance"
          ? { distance: next as DistanceUnit | "" }
          : kind === "temperature"
            ? { temperature: next as TemperatureUnit | "" }
            : { timeFormat: next as TimeFormat | "" };
    return this.updatePreferences(patch).catch(this.report);
  }
  /**
   * Resolves to nothing, after reporting why, when the change was refused.
   * Writes go out one at a time, so quick taps reach the server in the order they were made.
   */
  updateLists(ops: ListOp[]): Promise<ListResults | void> {
    let locked = "";
    const write = this.listWrites
      .then(() => this.call<ListResults>("lists", { ops }))
      .catch(error => {
        // Something confirmed is in the way. Only a single change can be asked about, so a yes never covers more.
        if (error instanceof Failure && error.status === 409 && ops.length === 1) locked = error.message;
        else this.report(error);
        // Drop every tap shown early. Those still on their way come back with their own sync.
        if (this.state.trip !== this.listsSaved) this.state = { ...this.state, trip: this.listsSaved };
      });
    this.listWrites = write;
    return write.then(done => (locked ? this.askFirst(locked, ops[0]) : done));
  }
  private askFirst(notice: string, op: ListOp) {
    this.locked?.answer(false);
    const { confirmed: _, ref: __, info: ___, ...times } = op;
    const proposal = op.op === "remove-plan" ? { op: "propose", plan: op.plan, remove: true }
      : op.op === "edit-plan" && ["date", "end", "time", "endTime", "zone", "endZone"].some(name => name in op) ? { ...times, op: "propose" } : undefined;
    return new Promise<ListResults | void>(resolve => {
      this.locked = {
        notice,
        removes: op.op.startsWith("remove") || (op.op === "accept" && !!this.itinerary?.proposed.some(({ kind, from, proposal }) => kind === "remove" && from?.plan.confirmed && (op.proposals as string[]).includes(proposal.id))),
        ...(proposal && { propose: () => { this.locked = undefined; resolve(this.updateLists([proposal])); } }),
        answer: yes => {
          this.locked = undefined;
          resolve(yes ? this.updateLists([{ ...op, override: true }]) : undefined);
        },
      };
    });
  }
  // Show a tap at once. The next sync carries what the server made of it.
  private patchItem(id: string, change: (item: ListItem) => Partial<ListItem>) {
    const trip = this.state.trip;
    if (!trip) return;
    const patch = (items: ListItem[]) => items.map(item => (item.id === id ? { ...item, ...change(item) } : item));
    const lists = trip.lists.map(list => ({ ...list, items: patch(list.items) }));
    this.state = { ...this.state, trip: { ...trip, lists, ...(trip.unlisted && { unlisted: patch(trip.unlisted) }) } };
  }
  // Touches only this person's vote, so everyone else's stay as the latest sync left them.
  private withVote(item: ListItem, level: VoteLevel | null) {
    const { [this.user]: _, ...votes } = item.votes;
    return { votes: level ? { ...votes, [this.user]: level } : votes };
  }
  vote(item: ListItem, level: VoteLevel | null) {
    this.patchItem(item.id, now => this.withVote(now, level));
    return this.updateLists([{ op: "vote", item: item.id, level }]);
  }
  open(item: ListItem, plan = "") {
    this.shownPlan = plan;
    this.shown = item.id;
  }
  /** What people need at hand for an item, in the words to show. */
  refs(item: ListItem) {
    return itemRefs(item, this.trip, this.state.artifacts, id => this.member(id).name);
  }
  /** Puts files on an item for everyone. */
  async attach(item: ListItem, files: File[]) {
    const form = new FormData();
    form.set("item", item.id);
    for (const file of files) form.append("file", file);
    await this.call("attach", form).catch(this.report);
  }
  plan(item: ListItem) {
    this.planning = { item: item.id, date: this.trip?.dates?.start };
  }
  votePoll(poll: string, choice: string, several: boolean) {
    const tap = { poll, choice, several, on: !pollMembers(this.polls[poll] ?? {}, choice).includes(this.user) };
    this.pollTaps.push(tap);
    this.showPolls();
    // One at a time, so quick taps reach the server in the order they were made.
    this.pollWrites = this.pollWrites.then(() => this.call("poll", { poll, choice, on: tap.on })).then(
      () => (this.pollsSaved = withPollTaps(this.pollsSaved, [tap], this.user)), this.report,
    ).then(() => {
      this.pollTaps = this.pollTaps.filter(other => other !== tap);
      this.showPolls();
    });
    return this.pollWrites;
  }
  private showPolls() {
    this.state = { ...this.state, polls: withPollTaps(this.pollsSaved, this.pollTaps, this.user) };
  }
  setItemState(item: ListItem, state: ListItem["state"]) {
    this.patchItem(item.id, () => ({ state }));
    return this.updateLists([{ op: "set-state", item: item.id, state }]);
  }
  setItemDone(item: ListItem, done: boolean) {
    this.patchItem(item.id, () => ({ done: done || undefined }));
    return this.updateLists([{ op: "set-done", item: item.id, done }]);
  }
  setItemTrashed(item: ListItem, trashed: boolean) {
    const priorState = item.state;
    this.patchItem(item.id, now => ({
      trashed: trashed ? true : undefined,
      ...(trashed && now.state !== "idea" ? { state: "idea" as const } : {}),
      ...(!trashed && now.suggested ? { suggested: undefined } : {}),
    }));
    const write = this.updateLists([{ op: "set-trashed", item: item.id, trashed }]);
    if (!trashed) return write;
    return write.then(done => {
      if (done) {
        this.showUndo(`Moved ${item.name} to the dumpster`, async () => {
          this.patchItem(item.id, () => ({ trashed: undefined, ...(priorState !== "idea" ? { state: priorState } : {}) }));
          const ops: ListOp[] = [{ op: "set-trashed", item: item.id, trashed: false }];
          if (priorState !== "idea") ops.push({ op: "set-state", item: item.id, state: priorState });
          await this.updateLists(ops);
        });
      }
      return done;
    });
  }
  setListLayout(id: string, layout: ListLayout) {
    const trip = this.state.trip;
    if (trip) {
      this.state = {
        ...this.state,
        trip: {
          ...trip,
          lists: trip.lists.map(list => (list.id === id ? { ...list, layout: layout === "cards" ? undefined : layout } : list)),
        },
      };
    }
    return this.updateLists([{ op: "edit-list", list: id, layout }]);
  }
  /** Puts something on the itinerary. */
  schedule(item: ListItem, date: string) {
    const plan: Plan = { ...movePlan(undefined, { date }, item.type), id: "pending", by: this.user, at: Date.now() };
    this.patchItem(item.id, now => ({ plans: [...(now.plans ?? []), plan] }));
    return this.updateLists([{ op: "schedule", item: item.id, date }]);
  }
  /** A tentative plan moves at once. A confirmed one stays put until the person says yes. */
  editPlan(item: ListItem, plan: Plan, patch: PlanPatch & { confirmed?: boolean; ref?: string | null }) {
    const { confirmed: _, ref: __, ...times } = patch;
    if (!plan.confirmed) this.patchItem(item.id, now => ({
      plans: now.plans?.map(other => other.id === plan.id
        ? { id: plan.id, by: plan.by, at: plan.at, ...planNotes(plan), ...movePlan(other, times, item.type) } : other),
    }));
    return this.updateLists([{ op: "edit-plan", plan: plan.id, ...patch }]);
  }
  private patchTrip(patch: Partial<Trip>) {
    if (this.state.trip) this.state = { ...this.state, trip: { ...this.state.trip, ...patch } };
  }
  /** Makes proposals part of the itinerary. What is booked stays put until the person says yes. */
  accept(proposed: Proposed[]) {
    const ids = proposed.map(({ proposal }) => proposal.id);
    if (!proposed.some(({ from }) => from?.plan.confirmed)) {
      for (const { kind, entry, from } of proposed) this.patchItem(entry.item.id, now => ({
        ...(kind === "add" && { suggested: undefined }),
        plans: kind === "add" ? [...(now.plans ?? []), entry.plan]
          : kind === "remove" ? now.plans?.filter(plan => plan.id !== from!.plan.id)
          : now.plans?.map(plan => (plan.id === from!.plan.id ? { ...entry.plan, id: plan.id } : plan)),
      }));
      this.patchTrip({ proposals: this.trip?.proposals?.filter(({ id }) => !ids.includes(id)) });
    }
    return this.updateLists([{ op: "accept", proposals: ids }]);
  }
  async dismiss(proposed: Proposed[]) {
    const proposals = proposed.map(({ proposal }) => proposal.id);
    this.patchTrip({ proposals: this.trip?.proposals?.filter(({ id }) => !proposals.includes(id)) });
    if (await this.updateLists([{ op: "dismiss", proposals }]))
      this.showUndo(proposed.length === 1 ? `Dismissed the proposal for ${proposed[0].entry.item.name}` : `Dismissed ${proposed.length} proposals`, () => this.updateLists([{ op: "dismiss", proposals, undo: true }]));
  }
  /** Hides warnings for everyone, until it moves. */
  allow({ item, plan, warnings }: Entry) {
    this.patchItem(item.id, now => ({ plans: now.plans?.map(other => (other.id === plan.id ? { ...other, ok: [...(other.ok ?? []), ...warnings] } : other)) }));
    return this.updateLists([{ op: "allow", plan: plan.id, warnings }]);
  }
  moveList(id: string, to: number) {
    const trip = this.state.trip;
    if (!trip) return;
    const order = trip.lists.map(list => list.id);
    const from = order.indexOf(id);
    if (from < 0 || from === to || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    this.reorderLists(order);
  }
  reorderLists(order: string[]) {
    const trip = this.state.trip;
    if (!trip) return;
    const lists = orderLists(trip.lists, order);
    if (lists.every((list, i) => list.id === trip.lists[i]?.id)) return;
    const nextOrder = lists.map(list => list.id);
    this.state = { ...this.state, trip: { ...trip, lists } };
    // Show every move immediately, but only send the latest order after an in-flight save.
    const saving = !!this.listOrder;
    this.listOrder = nextOrder;
    if (saving) return;
    const flush = async () => {
      while (this.listOrder) {
        const pending = this.listOrder;
        const done = await this.updateLists([{ op: "reorder-lists", order: pending }]);
        if (this.listOrder === pending) {
          this.listOrder = undefined;
          if (!done && this.state.trip !== this.listsSaved) {
            this.state = { ...this.state, trip: this.listsSaved };
          }
        }
      }
    };
    void flush();
  }
  seeList(id: string) {
    if (document.hidden || !this.connected || !this.active) return;
    const added = this.newItems.find(({ list }) => list.id === id);
    if (added) {
      this.listsLooked = { ...this.listsLooked, [id]: added.item.n };
      remember(this.cacheKey + ":lists-looked", this.listsLooked);
    }
    // The server keeps one mark for all lists, so it waits until every list with something new was open.
    const latest = this.unseenItems[0]?.item.n ?? 0;
    if (this.newItems.length || latest <= this.listsSeen) return;
    this.listsSeen = latest;
    void this.updateLists([{ op: "seen" }]).then(done => {
      // Only the newest attempt may ask for another, or two refusals would retry each other forever.
      if (!done && this.listsSeen === latest) this.listsSeen = 0;
    });
  }
  report = (error: unknown) => {
    this.toast(errorText(error));
  };
  toast(text: string) {
    this.dismissUndo();
    if (this.bannerTimeout) clearTimeout(this.bannerTimeout);
    this.notice = text;
    this.bannerTimeout = setTimeout(() => (this.notice = ""), 4500);
  }
  showUndo(text: string, undo: string | (() => Promise<unknown> | void), onRestore?: (results: ListResults) => void) {
    if (this.bannerTimeout) clearTimeout(this.bannerTimeout);
    this.notice = "";
    if (this.undoTimeout) clearTimeout(this.undoTimeout);
    this.undoRemaining = 3000;
    if (typeof undo === "string") {
      this.undoAction = undefined;
      this.undoRestore = onRestore;
      this.undo = { id: ++this.undoSeq, text, token: undo };
    } else {
      this.undoAction = undo;
      this.undoRestore = undefined;
      this.undo = { id: ++this.undoSeq, text };
    }
    this.startUndoTimer();
  }
  private startUndoTimer() {
    if (this.undoTimeout) clearTimeout(this.undoTimeout);
    this.undoStarted = Date.now();
    this.undoTimeout = setTimeout(() => this.dismissUndo(), Math.max(50, this.undoRemaining));
  }
  pauseUndo() {
    if (!this.undo || !this.undoTimeout) return;
    clearTimeout(this.undoTimeout);
    this.undoTimeout = undefined;
    this.undoRemaining = Math.max(50, this.undoRemaining - (Date.now() - this.undoStarted));
  }
  resumeUndo() {
    if (!this.undo || this.undoTimeout) return;
    this.startUndoTimer();
  }
  dismissUndo() {
    if (this.undoTimeout) clearTimeout(this.undoTimeout);
    this.undoTimeout = undefined;
    this.undoRestore = undefined;
    this.undoAction = undefined;
    this.undo = null;
  }
  async runUndo() {
    const current = this.undo;
    const onRestore = this.undoRestore;
    const action = this.undoAction;
    if (!current) return;
    this.dismissUndo();
    if (action) return void (await action());
    if (!current.token) return;
    const res = await this.updateLists([{ op: "undo", undo: current.token }]);
    if (res && onRestore) onRestore(res);
  }
  async removeWithUndo(op: ListOp, text: string, onRestore?: (results: ListResults) => void) {
    const res = await this.updateLists([op]);
    const token = res?.results[0]?.undo;
    if (token) this.showUndo(text, token, onRestore);
    return res;
  }
  private restorePage() {
    this.pinnedPage = null;
    const saved = cached<string>(this.cacheKey + ":page:" + this.channelId);
    this.pageId = saved ?? "";
    this.showPages = saved !== "closed" && matchMedia("(min-width: 1050px)").matches;
  }
  openPage(page?: Artifact) {
    this.openTab(page?.id ?? "");
  }
  /** At something on it, when that is why it opens. */
  openItinerary(item = "") {
    if (item) this.itineraryGoal = { item };
    this.openTab(itineraryTab);
  }
  private openTab(id: string) {
    this.pinnedPage = null;
    this.pageId = id;
    this.showPages = !!id;
    remember(this.cacheKey + ":page:" + this.channelId, id || "closed");
  }
  private writeCache() {
    clearTimeout(this.save);
    this.save = undefined;
    this.pendingSave = false;
    if (!this.state.me) return;
    const messages = this.channels.flatMap(c => {
      const threads = this.channelThreads(c.id);
      return this.channelTimeline(c.id).slice(-historyLimit)
        .flatMap(m => [m, ...(threads.get(m.seq)?.slice(-historyLimit) ?? [])]);
    });
    // Taps shown ahead of the server stay out of the cache: a refused one must not come back on reload.
    remember(this.cacheKey, {
      state: { ...this.state, trip: this.listsSaved, polls: this.pollsSaved ?? {} },
      messages,
      ...(this.rates && { rates: this.rates }),
    });
  }
  private cache() {
    this.pendingSave = true;
    clearTimeout(this.save);
    this.save = setTimeout(() => this.writeCache(), 120);
  }
  flushCache() {
    if (this.pendingSave) this.writeCache();
  }
  markThreadSeen(rootSeq: number, seq: number) {
    if (seq <= (this.threadSeen[rootSeq] ?? 0)) return;
    this.threadSeen = { ...this.threadSeen, [rootSeq]: seq };
    remember(this.cacheKey + ":threads", this.threadSeen);
  }
  isThreadUnread(message: Message) {
    const summary = message.threadSummary;
    if (!summary || summary.authors[0] === this.user) return false;
    const seen = this.threadSeen[message.seq] ?? this.channelById(message.channel)?.read ?? 0;
    return summary.lastSeq > seen;
  }
  private receive(data: Sync | Presence | Joined | Signal) {
    if (data.type === "joined") return this.voice.joined(data);
    if (data.type === "signal") return this.voice.signal(data);
    if (data.type === "presence") {
      if (data.now) this.clockOffset = data.now - Date.now();
      if (data.progress && !sameJson(this.state.progress, data.progress)) {
        this.state = { ...this.state, progress: data.progress };
      }
      const prev = this.presence;
      const online = sameJson(prev.online, data.online) ? prev.online : data.online;
      const huddles = sameJson(prev.huddles, data.huddles) ? prev.huddles : data.huddles;
      const activity = sameJson(prev.activity, data.activity) ? prev.activity : data.activity;
      const prevTyping = prev.typing ?? emptyTyping;
      const nextTyping = data.typing ?? emptyTyping;
      const typing = sameJson(prevTyping, nextTyping) ? prevTyping : nextTyping;
      if (
        online !== prev.online ||
        huddles !== prev.huddles ||
        activity !== prev.activity ||
        typing !== prevTyping
      ) {
        this.presence = { type: "presence", online, huddles, activity, typing };
      }
      this.voice.update(huddles[this.voice.channel]);
      return;
    }
    if (data.state.me !== this.user) return;
    const before = this.state;
    // Preserve references on unchanged slices so ordinary chat and read updates don't recompute views.
    if (sameJson(before.members, data.state.members)) data.state.members = before.members;
    if (sameJson(before.emoji, data.state.emoji)) data.state.emoji = before.emoji;
    const savedTrip = data.state.trip;
    if (savedTrip && this.listOrder) {
      data.state.trip = { ...savedTrip, lists: orderLists(savedTrip.lists, this.listOrder) };
    }
    if (sameJson(before.trip, data.state.trip)) data.state.trip = before.trip;
    this.prefSaved = data.state.preferences;
    if (this.prefPending > 0) data.state.preferences = before.preferences;
    else if (sameJson(before.preferences, data.state.preferences)) data.state.preferences = before.preferences;
    if (sameJson(before.integrations, data.state.integrations)) data.state.integrations = before.integrations;
    if (sameJson(before.progress, data.state.progress)) data.state.progress = before.progress;
    data.state.channels = preserveList(before.channels, data.state.channels);
    data.state.artifacts = preserveList(before.artifacts, data.state.artifacts);
    this.pollsSaved = data.state.polls;
    if (this.pollTaps.length) data.state.polls = withPollTaps(this.pollsSaved, this.pollTaps, this.user);
    this.state = data.state;
    this.listsSaved = savedTrip;
    if (before.channels.some(c => !this.channelMap.has(c.id))) {
      this.setMessages(this.messages.filter(m => this.channelMap.has(m.channel)));
      this.setOutgoing(this.outgoing.filter(o => this.channelMap.has(o.message.channel)));
    }
    if (data.reset) {
      this.end = [];
      this.threadLoaded = [];
      this.threadEnd = [];
      this.fetchedMessages.clear();
    }
    if (data.messages.length || data.reset) {
      for (const m of data.messages) {
        if (this.fetchedMessages.has(m.seq)) this.fetchedMessages.set(m.seq, m);
      }
      const removed = new Set(data.messages.filter(m => m.deleted).map(m => m.seq));
      const shown = preview.current;
      if (shown?.room === this && (data.reset || removed.has(shown.message.seq))) preview.current = null;
      if (removed.size && this.outgoing.length) {
        this.setOutgoing(
          this.outgoing.map(item =>
            item.message.quote && removed.has(item.message.quote.seq)
              ? { ...item, message: { ...item.message, quote: null } }
              : item,
          ),
        );
      }
      this.setMessages(
        data.reset
          ? mergeMessages([], data.messages)
          : mergeMessages(this.messages, data.messages, before.seq),
      );
    }
    if (data.messages.length && this.outgoing.length) {
      this.setOutgoing(
        this.outgoing.filter(
          o => !data.messages.some(m => m.author === this.user && m.clientId === o.message.clientId),
        ),
      );
    }
    if (data.type === "sync" && data.messages.length) {
      let seenChanged = false;
      const nextSeen = { ...this.threadSeen };
      for (const message of data.messages) {
        const summary = message.threadSummary;
        if (!summary || summary.authors[0] === this.user || nextSeen[message.seq] !== undefined) continue;
        const channel = this.channelMap.get(message.channel);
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
      const notify: Message[] = [];
      let seenChanged = false;
      const nextSeen = { ...this.threadSeen };
      for (const message of data.messages) {
        if (message.seq <= before.seq) continue;
        // Anchor unread tracking before channel.read advances while a thread stays collapsed.
        if (message.thread && !message.deleted && message.author !== this.user && nextSeen[message.thread] === undefined) {
          nextSeen[message.thread] = before.seq;
          seenChanged = true;
        }
        const threadContext = message.thread
          ? {
              rootAuthor:
                data.messages.find(m => m.seq === message.thread)?.author ??
                this.messages.find(m => m.seq === message.thread)?.author,
            }
          : undefined;
        if (shouldNotify(this.state.preferences, message, this.me, undefined, threadContext)) notify.push(message);
      }
      if (notify.length) void announce(this, notify);
      if (seenChanged) {
        this.threadSeen = nextSeen;
        remember(this.cacheKey + ":threads", this.threadSeen);
      }
      if (this.active) {
        const first = this.pages[0];
        if (
          first &&
          !before.artifacts.some(a => a.channel === this.channelId) &&
          matchMedia("(min-width: 1050px)").matches
        )
          this.openPage(first);
      }
    }
    this.connected = true;
    this.disconnected = false;
    this.failureCount = 0;
    this.cache();
    if (data.type === "sync") void this.resend();
    this.preloadSoon();
  }
  private preloadSoon() {
    clearTimeout(this.preloading);
    if (this.active) this.preloading = setTimeout(() => void this.preload().catch(() => {}), preloadDelayMs);
  }
  /** Loads what someone may want to read without a connection: replies, the latest pages, recent visuals and what things look like. */
  private async preload() {
    if (!this.connected || !this.active || savesData()) return;
    const stale = this.messages.filter(m => !m.thread && m.threadSummary?.count &&
      (this.channelThreads(m.channel).get(m.seq)?.at(-1)?.seq ?? 0) < m.threadSummary.lastSeq);
    for (const root of stale.slice(-preloadedThreads)) await this.loadThread(root.channel, root.seq);
    if (stale.length) this.cache();
    const visuals = this.messages.flatMap(m => [...htmlKeys(m.text), ...(m.html ? [m.html] : [])]).slice(-preloadedVisuals);
    const pages = this.state.artifacts.map(page => this.contentUrl(page.key));
    // Pages hold HTML of their own, which only their text names.
    const inside = (await Promise.all(pages.map(url => pageText(this.space.id, url).catch(() => "")))).flatMap(htmlKeys);
    await savePages(this.space.id, [
      ...pages, ...inside.map(key => pageCopyUrl(key, true)), ...visuals.map(key => pageCopyUrl(key, false)),
    ]);
    this.preloadPhotos();
  }
  private connectionLost() {
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    clearTimeout(this.typingTimer);
    this.typingTimer = undefined;
    this.typingState = undefined;
    this.voice.disconnected();
    this.presence = { ...this.presence, huddles: {}, typing: [] };
    this.connected = false;
    this.disconnected = this.active;
  }
  connect = () => {
    clearTimeout(this.retry);
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return;
    // Focus or an online event can replace a closing socket before its close event arrives.
    if (this.connected) this.connectionLost();
    const url = new URL(this.base + "/socket", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("since", String(this.state.seq));
    if (!this.active) url.searchParams.set("background", "1");
    const socket = new WebSocket(url);
    this.socket = socket;
    this.expectReply(socket, 15000);
    socket.onmessage = event => {
      if (this.socket !== socket) return;
      clearTimeout(this.timeout);
      if (event.data !== "pong") {
        let data: Sync | Presence | Joined | Signal;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        this.receive(data);
        if (data.type === "sync") {
          this.voice.reconnect();
          if (this.active) this.resume();
          else if (this.socket?.readyState === WebSocket.OPEN) this.socket.send("background");
        }
      }
    };
    socket.onclose = e => {
      if (this.socket !== socket) return;
      this.connectionLost();
      if (e.code === 4001) void this.refused(socket);
      else this.reconnectSoon();
    };
  };
  private reconnectSoon() {
    if (this.active) this.retry = setTimeout(this.connect, Math.min(15000, 400 * 2 ** this.failureCount++));
  }
  /** The server won't have this person here. Their session tells whether that is about this workspace or about all of them. */
  private async refused(socket: WebSocket) {
    const session = await request<Session>("/api/account/session").catch(() => undefined);
    if (this.socket !== socket) return;
    if (!session) return this.reconnectSoon();
    if (session.user?.id === this.user && !session.spaces.some(space => space.id === this.space.id)) return this.gone();
    forget();
    location.replace("/");
  }
  /** This person can no longer open the workspace. Their other ones stay as they are. */
  private gone() {
    const { active } = this;
    this.destroy();
    forgetSpace(this.user, this.space.id);
    if (active) location.replace("/");
  }
  async leave() {
    await this.call("remove-member", { member: this.user });
    this.gone();
  }
  // A phone can wake with an apparently open socket whose network is gone.
  private expectReply(socket: WebSocket, ms: number) {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      if (this.socket !== socket) return;
      this.connectionLost();
      socket.close();
      if (this.active) this.connect();
    }, ms);
  }
  private checkConnection = () => {
    const socket = this.socket;
    if (socket?.readyState === WebSocket.OPEN && this.connected) {
      socket.send("ping");
      this.expectReply(socket, 6000);
    } else this.connect();
  };
  private tick = () => {
    this.now = Date.now();
  };
  private clock = setInterval(this.tick, 30_000);
  resume = () => {
    this.tick();
    clearInterval(this.heartbeat);
    if (!this.active) return;
    if (this.connected && this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(document.hidden ? "hidden" : "visible");
    if (document.hidden) this.stopTyping();
    if (document.hidden && !this.voice.channel) {
      if (this.connected) clearTimeout(this.timeout);
      return;
    }
    this.failureCount = 0;
    this.checkConnection();
    // Keep pinging even in busy channels. Push suppression relies on a recent ping.
    if (this.connected) this.heartbeat = setInterval(this.checkConnection, 25000);
  };
  /**
   * Release network and timer resources on pagehide while keeping reactive effects
   * and pool membership intact so bfcache restores (`pageshow`) resume cleanly.
   */
  suspend() {
    this.flushCache();
    this.voice.reset();
    clearTimeout(this.retry);
    clearTimeout(this.timeout);
    clearInterval(this.heartbeat);
    clearTimeout(this.typingTimer);
    this.typingTimer = undefined;
    this.typingState = undefined;
    clearTimeout(this.save);
    clearTimeout(this.preloading);
    clearTimeout(this.resending);
    clearTimeout(this.bannerTimeout);
    clearTimeout(this.undoTimeout);
    const socket = this.socket;
    this.socket = undefined;
    this.connected = false;
    socket?.close();
  }
  destroy() {
    clearInterval(this.clock);
    this.suspend();
    this.active = false;
    this.stopEffects?.();
    this.stopEffects = undefined;
    if (roomPool.get(this.poolKey) === this) roomPool.delete(this.poolKey);
  }

  async read(channel: Channel) {
    if (!channel.unread || document.hidden || !this.connected || !this.active || (this.lastRead.get(channel.id) ?? 0) >= channel.last)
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
    this.setMessages(mergeMessages(older, this.messages));
    if (older.length < historyLimit && !this.end.includes(channel)) this.end = [...this.end, channel];
  }
  async loadThread(channel: string, thread: number, before?: number) {
    const query = `history?channel=${encodeURIComponent(channel)}&thread=${thread}${before ? `&before=${before}` : ""}`;
    const loaded = await this.call<Message[]>(query);
    this.setMessages(mergeMessages(loaded, this.messages));
    if (!this.threadLoaded.includes(thread)) this.threadLoaded = [...this.threadLoaded, thread];
    if (loaded.length < historyLimit && !this.threadEnd.includes(thread)) this.threadEnd = [...this.threadEnd, thread];
  }
  send(text: string, files: File[], reply?: Quote, thread?: number, channel = this.channelId) {
    this.stopTyping(channel, thread);
    const message: Message = {
      seq: --this.tempSeq,
      clientId: crypto.randomUUID(),
      channel,
      text,
      author: this.user,
      origin: "human",
      at: Date.now(),
      deleted: false,
      edited: null,
      reactions: {},
      files: files.map(f => ({ key: "", name: f.name, type: f.type, size: f.size })),
      quote: reply ?? null,
      ...(thread && { thread }),
    };
    const item = { message, files };
    this.setOutgoing([...this.outgoing, item]);
    void this.retrySend(item);
  }
  discard(id: string) {
    this.setOutgoing(this.outgoing.filter(o => o.message.clientId !== id));
  }
  private async resend() {
    clearTimeout(this.resending);
    // One at a time, so they arrive in the order they were written.
    for (const { message } of this.outgoing.filter(o => o.waiting)) {
      if (!this.connected) return;
      // It can be discarded while an earlier one uploads.
      const item = this.outgoing.find(o => o.message.clientId === message.clientId);
      if (item?.waiting) await this.retrySend(item);
    }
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
    const update = (error?: string, waiting = false) => {
      this.setOutgoing(this.outgoing.map(o => (o.message.clientId === message.clientId ? { ...o, error, waiting } : o)));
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
      if (!this.messages.some(m => m.seq === result.seq)) this.setMessages(mergeMessages(this.messages, [result]));
      this.discard(message.clientId);
    } catch (error) {
      if (error instanceof Failure && error.status < 500) return update(error.message);
      update("Not sent yet. It goes out when you’re back online.", true);
      // A short gap can pass without the socket noticing.
      if (this.connected) this.resending = setTimeout(() => void this.resend(), resendDelayMs);
    }
  }
}
