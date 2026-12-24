import { decodeHTML } from "entities";
import { emailAddress, maxText, type Space } from "@repo/shared";
import type { Context } from "./actions.ts";
import { directory, type Bindings } from "./api.ts";
import { Problem, requireThat } from "./db.ts";
import { upload } from "./files.ts";
import { channel, email, parse } from "./input.ts";

const unavailable = "No matching channel. Check the address and send from your SpeakEasy account email.";
const googleConfirmHosts = new Set([
  "mail-settings.google.com",
  "isolated.mail.google.com",
  "mail.google.com",
]);

function isGoogleConfirmUrl(value: string, requireVerifyPath = false) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      googleConfirmHosts.has(url.hostname) &&
      url.pathname.startsWith(requireVerifyPath ? "/mail/vf-" : "/mail/")
    );
  } catch {
    return false;
  }
}

function htmlAttr(attrs: string, name: string) {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  const raw = match?.[1] ?? match?.[2] ?? match?.[3];
  return raw === undefined ? undefined : decodeHTML(raw);
}

export function gmailConfirmUrl(text?: string | null, html?: string | null) {
  for (const source of [text, html]) {
    if (!source) continue;
    const matches = source.matchAll(
      /https:\/\/(?:mail-settings|isolated\.mail|mail)\.google\.com\/mail\/vf-[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/g,
    );
    for (const [raw] of matches) {
      const cleaned = decodeHTML(raw).replace(/[.,;:)>'"\]]+$/, "");
      if (isGoogleConfirmUrl(cleaned, true)) return new URL(cleaned).href;
    }
  }
  return null;
}

export async function confirmGmailForwarding(url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!isGoogleConfirmUrl(url, true)) return false;
  try {
    // Google's forwarding confirmation URL renders a public confirmation form (and historically
    // also accepts a direct POST). Fetch first so any form action, hidden fields, or cookies
    // travel with the POST.
    const getRes = await fetcher(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });
    const finalUrl = getRes.url || url;
    if (!isGoogleConfirmUrl(finalUrl)) return false;
    const html = await getRes.text();
    if (/confirmation\s+success|may\s+now\s+forward/i.test(html)) return true;

    const cookies = getRes.headers
      .getSetCookie?.()
      .map(cookie => cookie.split(";")[0]?.trim())
      .filter(Boolean)
      .join("; ");
    const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
    if (cookies) headers.set("cookie", cookies);

    let postUrl = finalUrl;
    const body = new URLSearchParams();
    const formMatch = /<form\b([^>]*)>([\s\S]*?)<\/form>/i.exec(html);
    if (formMatch) {
      const action = htmlAttr(formMatch[1], "action");
      if (action) {
        const resolved = new URL(action, finalUrl).href;
        if (!isGoogleConfirmUrl(resolved)) return false;
        postUrl = resolved;
      }
      for (const field of formMatch[2].matchAll(/<(input|button)\b([^>]*)>/gi)) {
        const tag = field[1].toLowerCase();
        const attrs = field[2];
        const type = htmlAttr(attrs, "type")?.toLowerCase() ?? (tag === "button" ? "submit" : "");
        if (type && type !== "hidden" && type !== "submit") continue;
        const fieldName = htmlAttr(attrs, "name");
        if (!fieldName) continue;
        body.append(fieldName, htmlAttr(attrs, "value") ?? "");
      }
    }

    const postRes = await fetcher(postUrl, {
      method: "POST",
      headers,
      body: body.size ? body.toString() : "",
      redirect: "follow",
      signal: AbortSignal.timeout(5000),
    });
    if (!postRes.ok || !isGoogleConfirmUrl(postRes.url || postUrl)) return false;
    const postHtml = await postRes.text();
    return /confirmation\s+success|may\s+now\s+forward/i.test(postHtml);
  } catch (error) {
    console.error("Gmail forwarding auto-confirm failed", error);
    return false;
  }
}

export async function mailTarget(
  recipient: string,
  spaces: Space[],
  hasChannel: (space: string, name: string) => Promise<boolean>,
) {
  const match = /^(chat|speakeasy)\+(?:([^+@]+)\+)?([^+@]+)@stf\.lol$/.exec(recipient);
  requireThat(match, "Use the email address shown in the channel.");
  const [, alias, rawSlug, rawName] = match;
  const slug = rawSlug?.normalize("NFKC").toLowerCase();
  const name = parse(channel.shape.name, rawName);
  const exact = slug ? spaces.filter(space => space.slug === slug) : spaces;
  const candidates = exact.length ? exact : spaces.filter(space => space.aliases?.includes(slug!));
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

export async function receiveMail(
  form: FormData,
  ctx: Context,
  user: string,
  name: string,
  fetcher: typeof fetch = fetch,
) {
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
  const confirmUrl = mail.confirmForwarding ? gmailConfirmUrl(plain, mail.html) : null;
  const confirmed = confirmUrl ? await confirmGmailForwarding(confirmUrl, fetcher) : false;
  const body = confirmed ? ["Forwarding confirmed automatically.", plain].filter(Boolean).join("\n\n") : plain;
  const text = [mail.subject, body].filter(Boolean).join("\n\n");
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
      sender: mail.from ?? mail.sender,
      at: store.now(),
      text: text.length > maxText ? text.slice(0, maxText - 1) + "…" : text,
      files: uploaded,
    });
    ctx.changed(result, "post");
  } catch (error) {
    await cleanup();
    throw error;
  }
}
