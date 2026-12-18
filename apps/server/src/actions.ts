import { z } from "zod";
import { maxText, type Member, type Message } from "@repo/shared";
import { directory, type Bindings } from "./api.ts";
import { digest, id, Problem, requireThat } from "./db.ts";
import { content, decodeBase64, download, isImage, savePage, upload, uploadAvatar } from "./files.ts";
import * as input from "./input.ts";
import { key, cursor, parse } from "./input.ts";
import { checkEndpoint } from "./outbound.ts";
import type { Store } from "./store.ts";

export type Actor = { member: Member; session: string; expires: number };
export type Context = {
  store: Store;
  env: Bindings;
  space: string;
  changed: (message?: Message, posted?: boolean) => void;
  progressChanged: () => void;
  personal: (member: string) => void;
  wake: (agent?: string) => void;
  schedule: () => void;
  setStatus?: (agent: string, channel: string, text: string) => void;
};

const json = (body: unknown = { ok: true }) => Response.json(body, { headers: { "cache-control": "no-store" } });
const uuid = z.uuid();

export function updateActivity(ctx: Context, agent: string, { channel, reply, text }: z.infer<typeof input.agentActivity>) {
  ctx.store.channel(channel, agent);
  // Background jobs share an agent identity with workers answering individual messages.
  if (reply === undefined) ctx.setStatus?.(agent, channel, text);
  else if (ctx.store.deliveries.updateProgress(agent, channel, text, reply)) ctx.progressChanged();
  return { ok: true, channel, reply, text };
}

async function messageRequest(req: Request) {
  if (req.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await req.formData();
    const data = JSON.parse(String(form.get("data")));
    return { data, files: form.getAll("file") as File[] };
  }
  return { data: await req.json(), files: [] as File[] };
}

export async function saveProfile(
  { store, env, space, changed }: Context,
  target: string,
  { name, avatarBase64, avatarMimeType }: z.infer<typeof input.profile>,
) {
  let avatar: string | undefined;
  if (avatarBase64) {
    requireThat(avatarMimeType, "Supply avatarMimeType with avatarBase64.");
    avatar = await uploadAvatar(env.FILES, space, decodeBase64(avatarBase64), avatarMimeType);
  }
  requireThat(name !== undefined || avatar !== undefined, "Supply a name or avatar.");
  const { member, previousAvatar } = store.updateProfile(target, { name, avatar });
  changed();
  // A cleanup failure must not turn an already visible profile change into a failed save.
  if (previousAvatar) await env.FILES.delete(`${space}/${previousAvatar}`).catch(console.error);
  return member;
}

export async function actions(req: Request, actor: Actor, ctx: Context) {
  const { space, store, env, changed, personal, wake } = ctx;
  const { member: me, session } = actor;
  const { pathname, searchParams: query } = new URL(req.url);
  const path = pathname.split("/").pop();
  const agent = () => requireThat(me.kind === "agent", "Only an agent can do this.", 403);
  const channelId = () => parse(key, query.get("channel"));
  const { sql, deliveries } = store;
  switch (`${req.method} ${path}`) {
    case "GET state":
      return json(store.state(me.id));
    case "GET history": {
      const before = query.get("before");
      return json(store.history(channelId(), before ? parse(cursor, Number(before)) : undefined));
    }
    case "POST invite":
      requireThat(me.kind === "human", "Only people can issue invitations.", 403);
      return json({ token: await directory(env).invite(space) });
    case "POST channels": {
      const data = parse(input.channel, await req.json());
      const id = store.createChannel(data.name, data.description);
      changed();
      return json(store.channel(id, me.id));
    }
    case "POST dm": {
      const { agent } = parse(z.object({ agent: key }), await req.json());
      const id = store.direct(me, agent);
      changed();
      return json({ id });
    }
    case "POST continue": {
      deliveries.continueDirect(me, parse(z.object({ channel: key }), await req.json()).channel);
      changed();
      wake();
      return json();
    }
    case "POST messages":
    case "POST webhook": {
      const { data, files } = await messageRequest(req);
      const message = parse(input.post, data);
      const webhook = path === "webhook";
      if (webhook || message.card) agent();
      requireThat(!webhook || !message.card, "Only an agent can send interactive HTML.");
      const clientId = message.clientId ?? crypto.randomUUID();
      const duplicate = store.duplicate(me.id, clientId);
      if (duplicate) return json(duplicate);
      store.authorizePost(message.channel, me.id, message.reply);
      const card = message.card && {
        title: message.card.title,
        height: message.card.height,
        key: await savePage(env.FILES, space, message.card.html, "html"),
      };
      const uploaded = files.length ? await upload(env.FILES, space, files) : [];
      const prior = store.duplicate(me.id, clientId);
      if (prior) return json(prior);
      const result = store.post({
        author: me.id,
        clientId,
        channel: message.channel,
        reply: message.reply,
        text: message.text,
        at: store.now(),
        origin: webhook ? "webhook" : me.kind,
        card: card ?? null,
        files: uploaded,
      });
      if (result.origin === "agent" && !message.reply) ctx.setStatus?.(me.id, message.channel, "");
      changed(result, true);
      return json(result);
    }
    case "PATCH messages": {
      const { seq, text } = parse(input.edit, await req.json());
      const result = store.edit(me.id, seq, text);
      changed(result);
      return json(result);
    }
    case "DELETE messages": {
      const { seq } = parse(z.object({ seq: cursor }), await req.json());
      const removed = store.message(seq);
      const result = store.edit(me.id, seq, null);
      changed(result);
      const keys = removed.files.map(file => `${space}/${file.key}`);
      if (removed.card) keys.push(`pages/${removed.card.key}`);
      if (keys.length) await env.FILES.delete(keys);
      return json(result);
    }
    case "POST reaction": {
      const { seq, emoji } = parse(input.reaction, await req.json());
      const message = store.react(me.id, seq, emoji);
      changed(message);
      return json(message);
    }
    case "POST emoji": {
      const form = await req.formData();
      const name = parse(input.custom, form.get("name"));
      const file = form.get("file");
      requireThat(
        file instanceof File && isImage(file.type) && file.size <= 512 * 1024,
        "Choose a PNG, JPEG, GIF, WebP or AVIF under 512 KB.",
      );
      requireThat(!sql("SELECT 1 FROM emoji WHERE name=?", name).length, "That emoji already exists.");
      const [image] = await upload(env.FILES, space, [file]);
      sql("INSERT INTO emoji VALUES(?,?)", name, image.key);
      store.bump();
      changed();
      return json({ name, key: image.key });
    }
    case "GET file":
      return download(env.FILES, space, parse(uuid, query.get("key")), req.headers);
    case "GET content":
      return content(env.FILES, space, parse(uuid, query.get("key")));
    case "GET artifacts":
      return json(store.versions(parse(key, query.get("id"))));
    case "POST artifacts": {
      agent();
      const { content, ...page } = parse(input.artifact, await req.json());
      store.authorizePost(page.channel, me.id);
      const pageKey = await savePage(env.FILES, space, content, page.format);
      const result = store.publish(me, { ...page, key: pageKey });
      changed();
      return json(result);
    }
    case "POST read": {
      const { channel, seq } = parse(z.object({ channel: key, seq: cursor }), await req.json());
      store.markRead(me.id, channel, Math.min(seq, store.channel(channel, me.id).last));
      personal(me.id);
      return json();
    }
    case "POST preferences": {
      const preferences = parse(input.preferences, await req.json());
      sql("UPDATE members SET preferences=? WHERE id=?", JSON.stringify(preferences), me.id);
      personal(me.id);
      return json(preferences);
    }
    case "GET push-key":
      return json({ key: (await directory(env).vapid()).publicKey });
    case "POST push-status": {
      const { endpoint } = parse(z.object({ endpoint: z.string() }), await req.json());
      return json({
        enabled: !!sql(
          "SELECT 1 FROM subscriptions WHERE endpoint=? AND member=? AND session=?",
          endpoint,
          me.id,
          session,
        ).length,
      });
    }
    case "POST push": {
      requireThat(session, "Sign in to enable push.", 403);
      const subscription = parse(input.subscription, await req.json());
      checkEndpoint(subscription.endpoint, false);
      sql(
        "INSERT OR REPLACE INTO subscriptions VALUES(?,?,?,?)",
        subscription.endpoint,
        me.id,
        session,
        JSON.stringify(subscription),
      );
      return json();
    }
    case "DELETE push": {
      const { endpoint } = parse(z.object({ endpoint: z.string() }), await req.json());
      sql("DELETE FROM subscriptions WHERE endpoint=? AND member=?", endpoint, me.id);
      return json();
    }
    case "POST agent-setup": {
      const { agent: target } = parse(input.agentSetup, await req.json());
      const claimToken = `${crypto.randomUUID()}-${crypto.randomUUID().slice(0, 8)}`;
      const { expiresAt } = store.createClaim(me.id, await digest(claimToken), target ?? null);
      return json({ token: claimToken, expiresAt, ...(target && { agent: target }) });
    }
    case "POST profile":
    case "PATCH profile": {
      const { member: target = me.id, ...parsed } = parse(input.profile, await req.json());
      if (target !== me.id) {
        requireThat(
          parsed.name === undefined && sql("SELECT 1 FROM integrations WHERE agent=? AND owner=?", target, me.id).length,
          "You can only change your own avatar or one of your agents’ avatars.",
          403,
        );
      }
      return json(await saveProfile(ctx, target, parsed));
    }
    case "POST status": {
      agent();
      return json(updateActivity(ctx, me.id, parse(input.agentActivity, await req.json())));
    }
    case "POST agents":
    case "POST agent-token": {
      const data = await req.json();
      const token = crypto.randomUUID();
      const secret = crypto.randomUUID();
      const hash = await digest(token);
      let member: Member;
      if (path === "agent-token") {
        requireThat(env.APP_ENV === "development", "Not found.", 404);
        member = store.activate(me.id, parse(z.object({ agent: key }), data).agent, hash, secret);
      } else {
        const { name } = parse(z.object({ name: input.name }), data);
        member = store.addMember(id(), name, "agent", undefined, hash);
        deliveries.create(me.id, member.id, secret);
      }
      changed();
      return json({ member, token, secret });
    }
    case "POST integration": {
      const { agent, endpoint, secret, ...rules } = parse(input.config, await req.json());
      if (endpoint) checkEndpoint(endpoint, env.APP_ENV === "development");
      deliveries.settings(me.id, agent, rules, endpoint, secret);
      changed();
      wake(agent);
      return json();
    }
    case "POST pause": {
      const { agent, paused } = parse(z.object({ agent: key, paused: z.boolean() }), await req.json());
      deliveries.pause(agent, paused);
      changed();
      if (paused) ctx.schedule();
      else wake(agent);
      return json();
    }
    case "GET wake": {
      agent();
      const batch = deliveries.claim(me.id, channelId());
      if (batch) {
        changed();
        ctx.schedule();
      }
      return batch ? json(batch) : new Response(null, { status: 204 });
    }
    case "POST ack": {
      agent();
      const { channel, through } = parse(z.object({ channel: key, through: cursor }), await req.json());
      deliveries.ack(me.id, channel, through);
      changed();
      wake(me.id);
      return json();
    }
    default:
      throw new Problem("Not found.", 404);
  }
}

// Only the private ChannelEmail entry point reaches this function in production.
// The upstream email worker has already authenticated From and envelope alignment.
export async function receiveMail(form: FormData, ctx: Context) {
  const { store, space, env } = ctx;
  const mail = parse(input.email, JSON.parse(String(form.get("email"))));
  const [workspace, channel] = mail.channel.split(".");
  requireThat(workspace === space && channel, "Use the address shown in the channel.");
  const member = store.sql<{ id: string }>("SELECT id FROM members WHERE email=? AND kind='human'", mail.sender)[0];
  requireThat(member, "Forward this mail from your workspace email address.");
  requireThat(!store.channel(channel, member.id).dm, "Email can only go to a channel.");
  const clientId = `email:${channel}:${mail.id}`;
  if (store.duplicate(member.id, clientId)) return;
  const plain =
    mail.text?.trim() ||
    (mail.html ?? "")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<br\s*\/?>|<\/p>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replaceAll("&amp;", "&")
      .replaceAll("&nbsp;", " ")
      .trim();
  const text = [mail.subject, plain].filter(Boolean).join("\n\n");
  const files = form.getAll("file") as File[];
  const uploaded = await upload(env.FILES, space, files, text);
  if (store.duplicate(member.id, clientId)) return;
  const result = store.post({
    channel,
    clientId,
    author: member.id,
    origin: "email",
    sender: mail.sender,
    at: store.now(),
    text: text.length > maxText ? text.slice(0, maxText - 1) + "…" : text,
    card: null,
    files: uploaded,
  });
  ctx.changed(result, true);
}
