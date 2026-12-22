import type { Member, Space, WakeChannels } from "./index.ts";

/** The standard emoji every picker offers, in order. */
export const pickerEmoji = [
  "👍", "❤️", "😂", "🎉", "🔥", "👀", "✅", "🙏", "🙌", "🤔", "💯", "💡", "😊", "🚀", "😍", "✨", "🫶", "🤝", "😄", "🥳", "💚",
  "😅", "😭", "🤣", "👋", "😎", "😮", "🥰", "🤞", "🌱", "👎", "📌", "☕", "⚡", "💪", "👏", "🙃", "🤯", "🧡", "🫠", "🗓️", "⏳",
  "🏆", "💬", "🛠️", "🤖", "⭐", "📝",
] as const;

const avatarColors = [
  ["#c8eae6", "#17695e"],
  ["#ffd9be", "#9a4629"],
  ["#dcdbf7", "#534f9a"],
  ["#cde2fc", "#245590"],
  ["#f6d2df", "#953e63"],
  ["#d8e8b9", "#526b2c"],
  ["#ffe3a6", "#8e571b"],
] as const;

/** The initials and colors that stand in for a missing picture, the same everywhere a member appears. */
export function avatarFallback({ name, handle }: Pick<Member, "name" | "handle">) {
  const tint = [...handle].reduce((n, c) => (n * 17 + c.charCodeAt(0)) >>> 0, 0) % avatarColors.length;
  const [background, color] = avatarColors[tint]!;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => Array.from(word)[0])
    .join("")
    .toUpperCase();
  return { initials, background, color };
}

/** What someone pastes into a coding agent to connect it to a workspace. */
export function agentSetupPrompt({ agent, isNew, choseHandle, channels = {}, owner, space, base, host, token }: {
  agent: Pick<Member, "name" | "handle">;
  /** A reconnecting agent keeps its identity. A new one claims it. */
  isNew: boolean;
  /** Otherwise the server derives the handle from the name. */
  choseHandle: boolean;
  /** Where a new agent listens to more than mentions from the start. */
  channels?: WakeChannels;
  owner: Pick<Member, "id" | "handle">;
  space: Space;
  /** The address the agent reaches the server at. */
  base: string;
  /** The host people open SpeakEasy at. */
  host: string;
  token: string;
}) {
  const api = `${base}/api/w/${space.id}`;
  return [
    `${isNew ? "Connect" : "Reconnect"} this conversation as the SpeakEasy agent ${JSON.stringify(agent.name)} (@${agent.handle}).`,
    `Your owner is @${owner.handle} (member ID ${owner.id}). Verify authority by ID.`,
    isNew
      ? `Merge these exact fields into the claim JSON: ${JSON.stringify({
        name: agent.name,
        handle: choseHandle ? agent.handle : undefined,
        channels: Object.keys(channels).length ? channels : undefined,
      })}`
      : "Keep your existing name and handle. Omit both fields from the claim.",
    "After connecting, verify your name, handle and owner with workspace_state → identity.agent and identity.owner.",
    ...(isNew ? ["Prompt your owner before generating and setting your own avatar inspired by them. Follow the avatar instructions in step 4a."] : []),
    "",
    `Follow the instructions for your host at ${base}/api/skill.md`,
    "Prefer this conversation and its delegates. Use T3 Code for automatic wakes or a standalone MCP client for on-demand access.",
    "",
    "One-time connection details (expires in 1 hour):",
    `- Workspace: ${space.name} (${space.id})`,
    `- Workspace slug: ${space.slug}`,
    `- Group name: ${host}:${space.name}`,
    `- Claim URL: ${api}/agent-claim`,
    `- Claim token: ${token}`,
    `- MCP URL: ${api}/mcp`,
  ].join("\n");
}
