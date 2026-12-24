import { z } from "zod";
import { agentHandle, channelSlug, maxAvatar, maxPage, wakeSources, type HuddleRequest, type TypingRequest } from "@repo/shared";
import { Problem } from "./db.ts";

export const name = z.string().trim().min(1).max(60);
export const key = z.string().regex(/^[a-f0-9]{16}$/);
export const cursor = z.number().int().positive();
export const start = z.object({
  destination: z.string().max(2048).default("/"),
  invite: z.string().min(1).max(128).optional(),
  setup: z.string().max(128).optional(),
  workspace: name.optional(),
});
export const workspaceName = z.strictObject({ id: key, name });
const maxAvatarBase64 = Math.ceil((maxAvatar * 4) / 3) + 64;
export const workspaceIcon = z.strictObject({ id: key, imageBase64: z.string().min(1).max(maxAvatarBase64), imageMimeType: z.string().max(100) });
export const nativeStart = z.object({
  challenge: z.string().regex(/^[\w-]{43}$/),
  invite: z.string().min(1).max(128).optional(),
});
export const nativeFinish = z.object({ code: z.string().min(1).max(128), verifier: z.string().regex(/^[\w-]{43}$/) });
const channelName = z.string().transform(channelSlug)
  .pipe(z.string().min(1, "Use letters or numbers in the channel name.").max(48, "Keep the channel name under 48 characters."));
const channelDescription = z.string().trim().max(200);
export const channel = z.object({ name: channelName, description: channelDescription.default("") });
export const channelEdit = z.strictObject({ channel: key, name: channelName.optional(), description: channelDescription.optional() });
// HTML inside a message moves to storage before what is left has to fit `maxText`.
const documentText = z.string().trim().max(maxPage);
export const post = z.object({
  channel: key,
  text: documentText.default(""),
  clientId: z.string().min(1).max(100).optional(),
  reply: cursor.optional(),
  thread: cursor.optional(),
});
export const edit = z.object({
  seq: cursor,
  text: documentText.optional(),
});
export const reaction = z.object({ seq: cursor, emoji: z.string().min(1).max(36) });
export const custom = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9_+-]{1,32}$/, "Use a short emoji name without spaces.");
export const artifact = z.object({
  id: key.optional(),
  channel: key,
  title: z.string().trim().min(1).max(100),
  content: z.string().min(1).max(maxPage),
});
/** Replaces exact pieces of a text, each of which has to occur once. */
export const replacements = z.array(z.strictObject({ old: z.string().min(1), new: z.string() })).min(1).max(40);
export const pollVote = z.strictObject({ poll: key, choice: z.string().min(1).max(400), on: z.boolean() });
export const wakeChannels = z.record(key, z.array(z.enum(wakeSources)).max(wakeSources.length));
export const config = z.object({
  agent: key,
  direct: z.boolean(),
  budget: z.number().int().min(0).max(100000),
  channels: wakeChannels,
  endpoint: z.url().max(2048).nullable(),
  secret: z.string().min(16).max(256).optional(),
});
export const agentSetup = z.object({
  agent: key.optional(),
});
const handle = z.string().trim().toLowerCase().regex(agentHandle, "Use up to 32 letters, numbers or hyphens.");
const claimIdentity = {
  channels: wakeChannels.optional(),
  handle: handle.optional(),
  token: z.string().min(16).max(128),
  name: name.optional(),
};
// An explicit null switches off automatic wakes on reconnect. Never infer it from missing credentials.
export const agentClaim = z.union([
  z.strictObject({ ...claimIdentity, webhookUrl: z.url().max(2048), secret: z.string().min(16).max(256) }),
  z.strictObject({ ...claimIdentity, webhookUrl: z.null() }),
]);
export const profile = z.strictObject({
  handle: handle.optional(),
  member: key.optional(),
  name: name.optional(),
  avatarBase64: z.string().min(1).max(maxAvatarBase64).optional(),
  avatarMimeType: z.string().min(1).max(64).optional(),
});
export const huddle: z.ZodType<HuddleRequest> = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("join"), channel: key, request: z.int(), muted: z.boolean(),
    resume: z.uuid().optional(), previousPeer: z.uuid().optional(),
  }),
  z.object({ type: z.literal("leave") }),
  z.object({ type: z.literal("stop-saving") }),
  z.object({ type: z.literal("recorder-failed") }),
  z.object({ type: z.literal("clip"), format: z.enum(["audio/mp4", "audio/webm"]) }),
  z.object({ type: z.literal("mute"), muted: z.boolean() }),
  z.object({
    type: z.literal("signal"),
    from: z.uuid(),
    to: z.uuid(),
    data: z.union([
      z.object({ type: z.enum(["offer", "answer"]), sdp: z.string() }),
      z.object({
        candidate: z.string(),
        sdpMid: z.string().nullable(),
        sdpMLineIndex: z.int().nullable(),
        usernameFragment: z.string().nullish(),
      }),
    ]),
  }),
]);
export const typing: z.ZodType<TypingRequest> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("typing"), channel: key, thread: cursor.optional(), reply: cursor.optional() }),
  z.object({ type: z.literal("typing-stop") }),
]);
export const agentActivity = z.object({
  channel: key,
  reply: cursor.optional(),
  text: z.string().trim().max(240).transform(text => text.replace(/\s+/g, " ")),
});
export const notifyRule = z.strictObject({ level: z.enum(["all", "mentions", "never"]), agents: z.enum(["mine", "never"]) });
// Both ways to change preferences, here and in MCP, take these.
export const notifyPreferences = {
  notify: notifyRule.extend({ sound: z.boolean() }).partial(),
  channelNotify: z.record(key, notifyRule.partial().nullable()),
};
export const preferences = z.object({
  channelOrder: z.array(key),
  // Empty strings go back to showing values as entered.
  currency: z.string().regex(/^([A-Z]{3})?$/),
  distance: z.enum(["", "mi", "km"]),
  temperature: z.enum(["", "F", "C"]),
  timeFormat: z.enum(["", "12h", "24h"]),
  ...notifyPreferences,
}).partial();
export const subscription = z.object({
  endpoint: z.url().max(4096).startsWith("https://"),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.base64url(), auth: z.base64url() }),
});
export const appleDevice = z.strictObject({ apple: z.string().regex(/^[a-f0-9]{64,200}$/), sandbox: z.boolean(), badge: z.boolean().optional() });
export const email = z.object({
  sender: z.email().toLowerCase(),
  from: z.string().trim().min(1).max(320).optional(),
  confirmForwarding: z.boolean().optional(),
  recipient: z.string().toLowerCase(),
  id: z.string().regex(/^[a-f0-9]{64}$/),
  subject: z.string().trim().max(998),
  text: z.string().nullish(),
  html: z.string().nullish(),
  contentIds: z.array(z.string().nullish()).max(20).optional(),
});
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Problem([issue.path.join("."), issue.message].filter(Boolean).join(" — "));
}
