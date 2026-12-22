export const typingTtlMs = 5_000;
export const typingRefreshMs = 2_500;
export const typingIdleMs = 3_500;

export type Typing = {
  member: string;
  channel: string;
  thread?: number;
  reply?: number;
};

export type TypingRequest =
  | { type: "typing"; channel: string; thread?: number; reply?: number }
  | { type: "typing-stop" };

export type TypingCandidate = Typing & { expires: number };

export type TypingGroup = {
  reply?: number;
  members: string[];
};

export function reconcileTyping(candidates: TypingCandidate[], now: number): Typing[] {
  const best = new Map<string, TypingCandidate>();
  for (const candidate of candidates) {
    if (candidate.expires <= now) continue;
    const key = `${candidate.channel}:${candidate.thread ?? 0}:${candidate.member}`;
    const current = best.get(key);
    if (!current || candidate.expires > current.expires) best.set(key, candidate);
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        a.channel.localeCompare(b.channel) ||
        (a.thread ?? 0) - (b.thread ?? 0) ||
        a.member.localeCompare(b.member),
    )
    .map(({ member, channel, thread, reply }) => ({
      member,
      channel,
      ...(thread ? { thread } : {}),
      ...(reply ? { reply } : {}),
    }));
}

export function groupTyping(entries: Typing[], me: string): TypingGroup[] {
  const byReply = new Map<number, string[]>();
  for (const entry of entries) {
    if (entry.member === me) continue;
    const key = entry.reply ?? 0;
    let members = byReply.get(key);
    if (!members) {
      members = [];
      byReply.set(key, members);
    }
    if (!members.includes(entry.member)) members.push(entry.member);
  }
  return [...byReply.entries()]
    .sort(([a], [b]) => a - b)
    .map(([reply, members]) => ({ ...(reply ? { reply } : {}), members }));
}

export function formatTypingNames(names: string[]): string {
  if (!names.length) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
