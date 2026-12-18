import { z } from "zod";
import { agentHandle, maxText, type HuddleRequest, type MapPin } from "@repo/shared";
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
export const channel = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,47}$/u, "Use letters, numbers, dashes or underscores for a channel name."),
  description: z.string().trim().max(200).default(""),
});
export const post = z.object({
  channel: key,
  text: z.string().trim().max(maxText).default(""),
  clientId: z.string().min(1).max(100).optional(),
  reply: cursor.optional(),
  card: z
    .object({ html: z.string().min(1), title: name, height: z.number().int().min(80).max(2000).default(240) })
    .optional(),
});
export const edit = z.object({ seq: cursor, text: z.string().trim().max(maxText) });
export const reaction = z.object({ seq: cursor, emoji: z.string().min(1).max(36) });
export const custom = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9_+-]{1,32}$/, "Use a short emoji name without spaces.");
const pin: z.ZodType<MapPin> = z.strictObject({
  placeId: z.string().max(1900).regex(/^[a-zA-Z0-9_-]+$/, "Use a Google Place ID without the places/ prefix."),
  name: z.string().trim().min(1),
  category: z.string().trim().min(1).optional(),
  day: z.string().trim().min(1).optional(),
  note: z.string().optional(),
});

export const artifact = z.object({
  id: key.optional(),
  channel: key,
  title: z.string().trim().min(1).max(100),
  format: z.enum(["markdown", "html", "map"]),
  content: z.string().min(1),
}).transform((page, ctx) => {
  if (page.format !== "map") return page;
  let data: unknown;
  try {
    data = JSON.parse(page.content);
  } catch {
    ctx.addIssue({ code: "custom", message: "Map content must be a JSON array of places." });
    return z.NEVER;
  }
  const pins = z.array(pin).min(1).safeParse(data);
  if (!pins.success) {
    ctx.addIssue({ code: "custom", message: z.prettifyError(pins.error) });
    return z.NEVER;
  }
  return { ...page, content: JSON.stringify(pins.data) };
});
export const config = z.object({
  agent: key,
  direct: z.boolean(),
  budget: z.number().int().min(0).max(100000),
  channels: z.record(key, z.array(z.enum(["human", "agent", "email", "webhook"])).max(4)),
  endpoint: z.url().max(2048).nullable(),
  secret: z.string().min(16).max(256).optional(),
});
export const agentSetup = z.object({
  agent: key.optional(),
});
const handle = z.string().trim().toLowerCase().regex(agentHandle, "Use up to 32 letters, numbers or hyphens.");
const claimIdentity = {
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
  avatarBase64: z.string().min(1).max(3 * 1024 * 1024).optional(),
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
export const agentActivity = z.object({
  channel: key,
  reply: cursor.optional(),
  text: z.string().trim().max(240).transform(text => text.replace(/\s+/g, " ")),
});
export const preferences = z.object({
  enabled: z.boolean(),
  humans: z.boolean(),
  agents: z.boolean(),
  sound: z.boolean(),
  channels: z.record(key, z.boolean()),
});
export const subscription = z.object({
  endpoint: z.url().max(4096).startsWith("https://"),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.base64url(), auth: z.base64url() }),
});
export const email = z.object({
  sender: z.email().toLowerCase(),
  recipient: z.string().toLowerCase(),
  id: z.string().regex(/^[a-f0-9]{64}$/),
  subject: z.string().trim().max(998),
  text: z.string().nullish(),
  html: z.string().nullish(),
});
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Problem([issue.path.join("."), issue.message].filter(Boolean).join(" — "));
}
