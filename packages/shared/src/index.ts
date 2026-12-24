import { docText } from "./blocks.ts";
import { inlineRanges, mentionRanges, type InlineRef } from "./mentions.ts";
export { inlineRanges, mentionRanges, type InlineRef };
export {
  messageLinkRanges,
  messageSnippet,
  parseMessageLink,
  plainTextSummary,
  type MessageLink,
  type MessageLinkRange,
} from "./references.ts";
export { isSameUrlText, markdownLink, markdownParser, type MarkdownToken, type MarkdownTokens } from "./markdown.ts";
export { replyTree } from "./replies.ts";
export {
  formatTypingNames,
  groupTyping,
  reconcileTyping,
  typingIdleMs,
  typingRefreshMs,
  typingTtlMs,
  type Typing,
  type TypingCandidate,
  type TypingGroup,
  type TypingRequest,
} from "./typing.ts";
export { nextStripOffset, stripEdges, type StripStop } from "./strip.ts";
export { dragPosition, type DragBox } from "./drag.ts";
export * from "./identity.ts";
export * from "./trip.ts";
export * from "./vote-scale.ts";
export * from "./itemTypes.ts";
export * from "./zones.ts";
export * from "./refs.ts";
export * from "./itinerary.ts";
export * from "./proposals.ts";
export * from "./blocks.ts";
export * from "./pageLayout.ts";
export * from "./geo.ts";
export * from "./views.ts";
export * from "./frame.ts";
export * from "./currency.ts";
export * from "./units.ts";
export * from "./offline.ts";
export * from "./sentry.ts";
import type { Polls } from "./views.ts";
import type { Trip } from "./trip.ts";
import type { Typing } from "./typing.ts";
import type { DistanceUnit, TemperatureUnit, TimeFormat } from "./units.ts";

export type Origin = "human" | "agent" | "email" | "webhook";
export type Identity = { id: string; name: string; email: string };
export type Space = {
  id: string;
  name: string;
  slug: string;
  /** Former URL slugs, so old links and email addresses still reach it until another workspace takes them. */
  aliases?: string[];
  /** The file key of its picture, served by the workspace itself. */
  icon?: string;
  /** The person who made it, or whoever has been here longest once they leave. */
  admin?: string;
};
export type Session = {
  user: Identity | null;
  readonly role?: "stefan";
  spaces: Space[];
  setup: boolean;
  editUrl?: string;
  /** Only on a development server, which has names instead of accounts. `person` is who a fresh start signs in as. */
  local?: { person: string };
  invite?: Space | null;
};
/** Admins change the workspace itself, remove people and delete what others made. The `stefan` role is one everywhere. */
export function isAdmin(space: Pick<Space, "admin">, user: string, role: Session["role"]) {
  return role === "stefan" || space.admin === user;
}

export type Member = {
  id: string;
  name: string;
  handle: string;
  aliases?: string[];
  kind: "human" | "agent";
  avatar?: string;
  /** No longer in the workspace. Still listed, because their messages stay. */
  removed?: true;
};

export type Channel = {
  id: string;
  name: string;
  /** Names it had before, so links and email addresses from then still work. */
  aliases?: string[];
  description: string;
  dm: [string, string] | null;
  last: number;
  read: number;
  unread: number;
  stopped: boolean;
};

export type FileRef = { key: string; name: string; size: number; type: string };
export type LinkPreview = {
  title: string;
  site: string;
  description: string;
  image?: string;
};
export type Quote = { seq: number; author: string; text: string; deleted: boolean };
export type ThreadSummary = { count: number; lastAt: number; lastSeq: number; authors: string[] };
export type Message = {
  seq: number;
  clientId: string;
  channel: string;
  author: string;
  origin: Origin;
  text: string;
  at: number;
  edited: number | null;
  /** The agent that last edited it for its author. */
  editor?: string;
  deleted: boolean;
  quote: Quote | null;
  thread?: number;
  threadSummary?: ThreadSummary;
  reactions: Record<string, string[]>;
  files: FileRef[];
  sender?: string;
  /** Stored HTML key for a forwarded email, served on the isolated card origin. */
  html?: string;
  progress?: { startedAt: number; timeline: AgentProgress["timeline"] };
};

export type Emoji = { name: string; key: string };
export type Artifact = {
  id: string;
  channel: string;
  title: string;
  version: number;
  author: string;
  /** Who made the first version. Their owner can delete the page. Missing on a list of versions. */
  creator?: string;
  at: number;
  key: string;
};
/** "owner" is anything the agent's owner posts, mail they forward included. "owner-email" is only that mail. */
export const wakeSources = ["human", "agent", "email", "webhook", "owner", "owner-email"] as const;
export type WakeSource = (typeof wakeSources)[number];
/** What wakes an agent in each channel without a mention. */
export type WakeChannels = Record<string, WakeSource[]>;
/** What people pick per channel: whose messages, and of what kind. Agents can combine sources freely through `update_settings`. */
export type WakeFilter = { people: "all" | "me"; content: "all" | "emails" };
export function wakeSourcesFor({ people, content }: WakeFilter): WakeSource[] {
  if (content === "emails") return [people === "me" ? "owner-email" : "email"];
  return people === "me" ? ["owner"] : ["human", "agent", "email", "webhook"];
}
/** Nothing for a mix that only an agent could have set up. */
export function wakeFilter(sources: readonly WakeSource[]): WakeFilter | undefined {
  const key = (list: readonly WakeSource[]) => [...new Set(list)].sort().join();
  return (["all", "me"] as const)
    .flatMap(people => (["all", "emails"] as const).map(content => ({ people, content })))
    .find(filter => key(wakeSourcesFor(filter)) === key(sources));
}
export type Rules = {
  direct: boolean;
  channels: WakeChannels;
  budget: number;
};
export type Integration = Rules & {
  agent: string;
  owner: string;
  paused: boolean;
  used: number;
  waiting: string[];
  needsToken: boolean;
  connected: boolean;
  endpoint?: string;
  lastError?: string;
};
export type NotifyRule = {
  /** Which messages from people notify. "never" silences agents too. */
  level: "all" | "mentions" | "never";
  /** Agents post too much to notify about everything, so at most what is meant for this person. */
  agents: "mine" | "never";
};
export type Preferences = {
  channelOrder?: string[];
  /** Show every price in this currency. Unset shows prices as entered. */
  currency?: string;
  /** Show every distance in miles or kilometers. Unset shows distances as entered. */
  distance?: DistanceUnit | "";
  /** Show every temperature in Fahrenheit or Celsius. Unset shows temperatures as entered. */
  temperature?: TemperatureUnit | "";
  /** Show every time in 12-hour or 24-hour format. Unset shows times as entered (or locale default for timestamps). */
  timeFormat?: TimeFormat | "";
  notify: NotifyRule & { sound: boolean };
  /** What a channel does differently from the workspace. */
  channelNotify: Record<string, Partial<NotifyRule>>;
};
export const defaultPreferences: Preferences = {
  notify: { level: "all", agents: "mine", sound: true },
  channelNotify: {},
};
export type PreferencesPatch = Partial<Omit<Preferences, "notify" | "channelNotify">> & {
  notify?: Partial<Preferences["notify"]>;
  /** Replaces the rule of each channel named. Null goes back to the workspace's. */
  channelNotify?: Record<string, Partial<NotifyRule> | null>;
};
export function patchPreferences(current: Preferences, { notify, channelNotify, ...rest }: PreferencesPatch): Preferences {
  const rules = Object.entries({ ...current.channelNotify, ...channelNotify });
  return {
    ...current,
    ...rest,
    notify: { ...current.notify, ...notify },
    channelNotify: Object.fromEntries(
      rules.filter((entry): entry is [string, Partial<NotifyRule>] => !!entry[1]?.level || !!entry[1]?.agents),
    ),
  };
}
export const agentLimit = 8;
export const wakeLimit = 50;
export const historyLimit = 50;
export const maxText = 16000;
export const maxFile = 20 * 1024 * 1024;
export const maxAvatar = 10 * 1024 * 1024;
export const maxPage = 5 * 1024 * 1024;
export const maxEmoji = 2 * 1024 * 1024;
export const emojiTypes = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];

export type AgentProgress = {
  agent: string;
  channel: string;
  reply: number;
  thread?: number;
  revision: number;
  phase: "queued" | "retrying" | "replying" | "working";
  timeline: { at: number; text: string }[];
  startedAt: number | null;
  updatedAt: number | null;
  text: string;
};

export type State = {
  me: string;
  identity?: { agent: Member; owner: Member };
  seq: number;
  channels: Channel[];
  members: Member[];
  integrations: Integration[];
  progress: AgentProgress[];
  emoji: Emoji[];
  artifacts: Artifact[];
  preferences: Preferences;
  /** Present only while trip planning is switched on for the workspace. */
  trip?: Trip;
  /** Who chose what in the polls of messages and pages. */
  polls: Polls;
};
export type Sync = { type: "sync" | "change"; reset: boolean; state: State; messages: Message[] };
export type Participant = { member: string; peer: string; muted: boolean };
export const huddleReconnectMs = 20_000;
export type Huddle = { id: string; participants: Participant[]; saving: boolean; recorder: string | null; stoppedBy?: string };
export type Signal = {
  type: "signal";
  from: string;
  to: string;
  data:
    | { type: "offer" | "answer"; sdp: string }
    | { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null; usernameFragment?: string | null };
};
export type HuddleRequest =
  | { type: "join"; channel: string; request: number; muted: boolean; resume?: string; previousPeer?: string }
  | { type: "leave" }
  | { type: "stop-saving" }
  | { type: "recorder-failed" }
  | { type: "clip"; format: "audio/mp4" | "audio/webm" }
  | { type: "mute"; muted: boolean }
  | Signal;
export type Joined = { type: "joined"; request: number; peer: string | null };
export type Presence = {
  type: "presence";
  now?: number;
  progress?: AgentProgress[];
  online: string[];
  huddles: Record<string, Huddle>;
  activity: Record<string, Record<string, string>>;
  typing?: Typing[];
};
export function handleFor(name: string) {
  return (
    name
      .normalize("NFKD")
      .replace(/\p{Mark}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 32) || "member"
  );
}
export const agentHandle = /^[a-z0-9][a-z0-9-]{0,31}$/;
export function availableHandle(name: string, taken: (handle: string) => boolean) {
  const base = handleFor(name);
  let handle = base;
  for (let n = 2; taken(handle); n++) {
    const suffix = `-${n}`;
    handle = `${base.slice(0, 32 - suffix.length)}${suffix}`;
  }
  return handle;
}

export function hasHandle(member: Member, handle: string) {
  return member.handle === handle || !!member.aliases?.includes(handle);
}

export type ThreadContext = { rootAuthor?: string };

/** What decides whether a message notifies someone. */
export type Notice = Pick<Message, "author" | "channel" | "origin" | "text" | "thread" | "deleted"> & {
  quote: { author: string } | null;
};

export function addressed(
  message: Notice,
  member: Member,
  mentions = mentionRanges(message.text),
  thread?: ThreadContext,
) {
  if (message.quote?.author === member.id || mentions.some(m => hasHandle(member, m.handle))) return true;
  if (!message.thread || !thread || thread.rootAuthor !== member.id) return false;
  // People get notified of any reply in a thread they started; agents auto-wake on any
  // human reply in a thread on their message (not agent replies, to avoid ping-pong).
  return member.kind === "human" || message.origin === "human";
}

function progressRank(progress: AgentProgress) {
  return progress.text ? 3 : progress.startedAt !== null ? 2 : progress.phase === "retrying" ? 1 : 0;
}

export function footerAgentProgress(
  direct: AgentProgress[],
  nested: AgentProgress[],
  threadOpen: boolean,
): AgentProgress[] {
  if (threadOpen || !nested.length) return direct;
  const directAgents = new Set(direct.map(p => p.agent));
  const best = new Map<string, AgentProgress>();
  for (const progress of nested) {
    if (directAgents.has(progress.agent)) continue;
    const current = best.get(progress.agent);
    if (
      !current ||
      progressRank(progress) > progressRank(current) ||
      (progressRank(progress) === progressRank(current) &&
        ((progress.updatedAt ?? 0) > (current.updatedAt ?? 0) ||
          ((progress.updatedAt ?? 0) === (current.updatedAt ?? 0) && progress.reply > current.reply)))
    ) {
      best.set(progress.agent, progress);
    }
  }
  return [...direct, ...best.values()];
}

export function shouldNotify(
  prefs: Preferences,
  message: Notice,
  member: Member,
  mentions?: ReturnType<typeof mentionRanges>,
  thread?: ThreadContext,
) {
  if (message.deleted || message.author === member.id) return false;
  const own = prefs.channelNotify[message.channel];
  const level = own?.level ?? prefs.notify.level;
  const agents = own?.agents ?? prefs.notify.agents;
  if (level === "never") return false;
  if (message.origin === "agent") {
    if (agents === "never") return false;
  } else if (level === "all") return true;
  return addressed(message, member, mentions, thread);
}

export function emailAddress(channel: string, workspaceSlug?: string, alias = "speakeasy") {
  return `${alias}+${workspaceSlug ? workspaceSlug + "+" : ""}${channel}@stf.lol`;
}

/** What someone typed as a channel name, in the letters, numbers, dashes and underscores a link and an address can carry. */
export function channelSlug(name: string) {
  return name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^[-_]+|-+$/g, "");
}

export function workspaceSlug(name: string): string {
  // Letters, numbers and combining marks keep international names readable and exclude asset paths like _app and *.js.
  const words = name.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu);
  const slug = words?.join("-") ?? "workspace";
  return /^(api|rooms|threads|users|account|index)$/.test(slug) ? `workspace-${slug}` : slug;
}

export function spaceSlugs(space: Pick<Space, "slug" | "aliases">): string[] {
  return space.aliases?.length ? [space.slug, ...space.aliases] : [space.slug];
}

export function hasSpaceSlug(space: Pick<Space, "slug" | "aliases">, slug: string): boolean {
  const target = slug.normalize("NFKC").toLowerCase();
  return space.slug === target || !!space.aliases?.includes(target);
}

export function findSpaceBySlug<T extends Pick<Space, "slug" | "aliases">>(spaces: readonly T[], slug: string): T | undefined {
  const target = slug.normalize("NFKC").toLowerCase();
  return spaces.find(item => item.slug === target) ?? spaces.find(item => item.aliases?.includes(target));
}

export function channelPath(spaceSlug: string, channel: Channel, members: Member[]): string {
  const segments = channel.dm
    ? ["dm", ...channel.dm.map(id => members.find(m => m.id === id)?.handle ?? id).sort()]
    : [channel.name];
  return "/" + [spaceSlug, ...segments].map(encodeURIComponent).join("/");
}

export function messagePath(
  spaceSlug: string,
  channel: Channel,
  members: Member[],
  seq: number,
  thread?: number,
): string {
  const base = channelPath(spaceSlug, channel, members);
  const params = new URLSearchParams();
  if (thread) params.set("thread", String(thread));
  params.set("m", String(seq));
  return `${base}?${params}`;
}

export function channelForPath(path: string, channels: Channel[], members: Member[]) {
  const name = path.replace(/\/+$/, "").normalize("NFC").toLowerCase();
  const pair = /^dm\/([^/]+)\/([^/]+)$/.exec(name);
  if (!pair) return channels.find(c => !c.dm && c.name === name) ?? channels.find(c => c.aliases?.includes(name));
  const first = members.find(m => hasHandle(m, pair[1]));
  const second = members.find(m => hasHandle(m, pair[2]));
  if (!first || !second || first.id === second.id) return;
  return channels.find(c => c.dm?.includes(first.id) && c.dm.includes(second.id));
}

export function channelName(channel: Channel, members: Member[]) {
  return channel.dm ? channel.dm.map(id => members.find(m => m.id === id)?.name ?? "Agent").join(" & ") : channel.name;
}

export function mergeMessages(previous: Message[], changes: Message[], since = 0) {
  if (!changes.length) return previous;
  const items = new Map(previous.map(m => [m.seq, m]));
  // An old edit can refresh a quote, but must never move the history cursor across a gap.
  const older = new Map<number, Message>();
  for (const message of changes) {
    if (message.seq <= since && !items.has(message.seq)) older.set(message.seq, message);
    else items.set(message.seq, message);
  }
  return [...items.values()]
    .sort((a, b) => a.seq - b.seq)
    .map(message => {
      const quote = message.quote;
      const parent = quote && (items.get(quote.seq) ?? older.get(quote.seq));
      if (!quote || !parent) return message;
      const next = excerpt(parent);
      if (
        quote.seq === next.seq &&
        quote.author === next.author &&
        quote.text === next.text &&
        quote.deleted === next.deleted
      ) {
        return message;
      }
      return { ...message, quote: next };
    });
}

export function canDeleteMessage(message: Message, member: Member, admin = false) {
  if (message.author === member.id) return true;
  if (member.kind !== "human") return false;
  return admin || (message.origin === "agent" && message.quote?.author === member.id);
}

export function excerpt(message: Message): Quote {
  const { seq, author, deleted } = message;
  const text = deleted ? "" : (docText(message.text) || message.files[0]?.name || "").slice(0, 160);
  return { seq, author, text, deleted };
}
