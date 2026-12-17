import { z } from "zod";
import { maxText } from "@repo/shared";
import { Problem } from "./db.ts";

export const name = z.string().trim().min(1).max(60);
export const key = z.string().regex(/^[a-f0-9]{16}$/);
export const cursor = z.number().int().positive();
export const account = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(256),
});
export const join = account.extend({
  name,
  invite: z.string().optional(),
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
export const artifact = z.object({
  id: key.optional(),
  channel: key,
  title: z.string().trim().min(1).max(100),
  format: z.enum(["markdown", "html"]),
  content: z.string().min(1),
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
export const agentClaim = z.object({
  token: z.string().min(16).max(128),
  name: name.optional(),
  webhookUrl: z.url().max(2048),
  secret: z.string().min(16).max(256),
});
export const profile = z.object({
  member: key.optional(),
  name: name.optional(),
  avatarBase64: z.string().min(1).max(3 * 1024 * 1024).optional(),
  avatarMimeType: z.string().min(1).max(64).optional(),
  clearAvatar: z.boolean().optional(),
});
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
  channel: z.string(),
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
