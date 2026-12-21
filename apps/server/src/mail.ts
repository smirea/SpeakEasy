import { decodeHTML } from "entities";
import { emailAddress, maxText, type Space } from "@repo/shared";
import type { Context } from "./actions.ts";
import { directory, type Bindings } from "./api.ts";
import { Problem, requireThat } from "./db.ts";
import { upload } from "./files.ts";
import { channel, email, parse } from "./input.ts";

const unavailable = "No matching channel. Check the address and send from your SpeakEasy account email.";

export async function mailTarget(
  recipient: string,
  spaces: Space[],
  hasChannel: (space: string, name: string) => Promise<boolean>,
) {
  const match = /^(chat|speakeasy)\+(?:([^+@]+)\+)?([^+@]+)@stf\.lol$/.exec(recipient);
  requireThat(match, "Use the email address shown in the channel.");
  const [, alias, slug, rawName] = match;
  const name = parse(channel.shape.name, rawName);
  const candidates = spaces.filter(space => !slug || space.slug === slug);
  // A failed lookup must abort routing. It could be a second match.
  const found = await Promise.all(candidates.map(space => hasChannel(space.id, name)));
  const matches = candidates.filter((_, i) => found[i]);
  requireThat(matches.length, unavailable);
  if (matches.length > 1) {
    const addresses = matches.map(space => emailAddress(name, space.slug, alias));
    throw new Problem("Several of your workspaces have this channel. Please resend to one address:\n" + addresses.join("\n"));
  }
  return { space: matches[0].id, name };
}

// Only the private email-save binding and signed-in development sessions reach this handoff.
export async function routeMail(form: FormData, env: Bindings) {
  const mail = parse(email, JSON.parse(String(form.get("email"))));
  const user = await directory(env).mailSender(mail.sender);
  requireThat(user, unavailable);
  const { space, name } = await mailTarget(mail.recipient, user.spaces, (id, name) =>
    env.WORKSPACE.getByName(id).hasMailChannel(user.id, mail.sender, name),
  );
  return env.WORKSPACE.getByName(space).inbound(
    new Request("https://speakeasy/inbound", { method: "POST", body: form }), user.id, name,
  );
}

export async function receiveMail(form: FormData, ctx: Context, user: string, name: string) {
  const { store, space, env } = ctx;
  const mail = parse(email, JSON.parse(String(form.get("email"))));
  const channel = store.mailChannel(user, mail.sender, name);
  requireThat(channel, unavailable);
  const clientId = `email:${channel}:${mail.id}`;
  if (store.duplicate(user, clientId)) return;
  const plain =
    mail.text?.trim() ||
    decodeHTML(
      (mail.html ?? "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
        .replace(/<\/(?:td|th)>/gi, " ")
        .replace(/<[^>]*>/g, ""),
    )
      .replaceAll("\u00a0", " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const text = [mail.subject, plain].filter(Boolean).join("\n\n");
  const files = form.getAll("file") as File[];
  const uploaded = await upload(env.FILES, space, files, text);
  const cleanup = () =>
    uploaded.length ? env.FILES.delete(uploaded.map(f => `${space}/${f.key}`)).catch(console.error) : Promise.resolve();
  if (store.duplicate(user, clientId)) {
    await cleanup();
    return;
  }
  try {
    const result = store.post({
      channel,
      clientId,
      author: user,
      origin: "email",
      sender: mail.sender,
      at: store.now(),
      text: text.length > maxText ? text.slice(0, maxText - 1) + "…" : text,
      card: null,
      files: uploaded,
    });
    ctx.changed(result, "post");
  } catch (error) {
    await cleanup();
    throw error;
  }
}
