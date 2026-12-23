import { buildPushPayload, type PushSubscription } from "@block65/webcrypto-web-push";
import { channelName, mentionRanges, messagePath, messageSnippet, shouldNotify, type Message } from "@repo/shared";
import { directory, type Bindings } from "./api.ts";
import { sendApple, type AppleDevice } from "./apns.ts";
import { requireThat } from "./db.ts";
import { reportError } from "./sentry.ts";
import type { Store } from "./store.ts";

export function publicHost(url: URL) {
  const host = url.hostname.replace(/\.+$/, "");
  return host.includes(".") && !/^\d+\.\d+\.\d+\.\d+$|\.localhost$|\.internal$|\.local$/.test(host);
}

export const appleEndpoint = (token: string) => `apple:${token}`;

export function checkEndpoint(endpoint: string, development: boolean) {
  const url = new URL(endpoint);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const secure = url.protocol === "https:" && publicHost(url);
  requireThat(
    !url.username && !url.password && (secure || (local && development && url.protocol === "http:")),
    "Use a public HTTPS URL or a local development server.",
  );
}

export async function deliver(store: Store, agent: string, channel: string, version: string) {
  const job = store.deliveries.webhook(agent, channel);
  if (!job) return;
  const { endpoint, wake, secret } = job;
  let failure: string | null = null;
  try {
    const body = JSON.stringify({ version, ...wake });
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
      "sign",
    ]);
    const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
    const signed = `sha256=${Buffer.from(signature).toString("hex")}`;
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        "content-type": "application/json",
        "x-speakeasy-signature": signed,
        // Existing webhook registrations still verify the original header.
        "x-chat-signature": signed,
        "idempotency-key": `${agent}/${channel}/${wake.through}`,
      },
      body,
    });
    if (!res.ok) failure = `Webhook returned ${res.status}. Retrying.`;
    await res.body?.cancel();
  } catch {
    failure = "Webhook unreachable. Retrying.";
  }
  return store.deliveries.finish(agent, channel, wake.through, endpoint, failure);
}

export async function push(env: Bindings, store: Store, space: string, message: Message, viewing: Set<string>) {
  const rows = store.sql<{ member: string; subscription: string }>(
    `SELECT member,subscription FROM subscriptions
    WHERE session IN (SELECT digest FROM sessions WHERE member<>'' AND expires>?)`,
    store.now(),
  );
  if (!rows.length) return;
  const author = store.member(message.author);
  const channel = store.channel(message.channel, message.author);
  const mentions = mentionRanges(message.text);
  const decision = new Map<string, boolean>();
  const targets = rows.filter(({ member }) => {
    if (viewing.has(member)) return false;
    let notify = decision.get(member);
    if (notify === undefined) {
      notify = shouldNotify(
        store.preferences(member),
        message,
        store.member(member),
        mentions,
        message.thread ? store.threadContext(message.thread) : undefined,
      );
      decision.set(member, notify);
    }
    return notify;
  });
  if (!targets.length) return;
  const { keys, slug } = await directory(env).pushConfig(space);
  const members = store.members();
  const data = {
    title: `${author.name} · ${channelName(channel, members)}`,
    url: slug ? messagePath(slug, channel, members, message.seq, message.thread) : null,
    body: messageSnippet(message, 240, true),
    space,
    channel: channel.id,
    seq: message.seq,
    ...(message.thread && { thread: message.thread }),
  };
  await Promise.all(
    targets.map(async row => {
      try {
        const sub: PushSubscription | AppleDevice = JSON.parse(row.subscription);
        if ("apple" in sub) {
          const { title, url, body, channel, seq } = data;
          const sound = store.preferences(row.member).notify.sound;
          if (await sendApple(env, sub, { title, url, body, channel, seq, sound }))
            store.sql("DELETE FROM subscriptions WHERE endpoint=?", appleEndpoint(sub.apple));
          return;
        }
        const payload = await buildPushPayload({ data, options: { ttl: 3600 } }, sub, keys);
        const response = await fetch(sub.endpoint, {
          ...payload,
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        });
        await response.body?.cancel();
        if (response.status === 404 || response.status === 410)
          store.sql("DELETE FROM subscriptions WHERE endpoint=?", sub.endpoint);
        else if (!response.ok) throw new Error(`The browser's push service refused a notification: ${response.status}`);
      } catch (error) {
        console.error("Notification delivery failed", error);
        reportError(error);
      }
    }),
  );
}
