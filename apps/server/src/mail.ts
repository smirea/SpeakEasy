import { decodeHTML } from "entities";
import { emailAddress, maxPage, maxText, type Message, type Space } from "@repo/shared";
import type { Context } from "./actions.ts";
import { directory, type Bindings } from "./api.ts";
import { Problem, requireThat } from "./db.ts";
import { isImage, savePage, upload } from "./files.ts";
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

function normalizeCid(value: string) {
  return decodeHTML(value).trim().replace(/^<|>$/g, "").toLowerCase();
}

function cleanPlain(text: string) {
  // Strip invisible email preheader padding (CGJ, soft hyphens, zero-width spaces/BOM, figure-space filler lines),
  // preserving U+200D ZERO WIDTH JOINER so joined emoji sequences stay intact.
  return text
    .replace(/[\u034f\u00ad\u200b\u200c\ufeff]/g, "")
    .replace(/^[ \t\u2007\u00a0]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Small cid images (logos, icons, QR codes) embed as data URLs so offline copies stay self-contained without
// cluttering attachments. Larger pasted photos stay in R2 and message.files so they never hit the 5 MB HTML cap.
const maxInlineCidBytes = 256 * 1024;
const maxInlineCidTotal = 1024 * 1024;

function prepareEmailHtml(
  rawHtml: string,
  cidToUrl: Map<string, string>,
  confirmed: boolean,
) {
  let html = rawHtml.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").trim();
  if (cidToUrl.size) {
    html = html.replace(/\bcid:([^"'\s)<>]+)/gi, (match, rawId: string) => {
      return cidToUrl.get(normalizeCid(rawId)) ?? match;
    });
  }
  if (confirmed) {
    const notice = `<p style="margin:0 0 12px;font-weight:600">Forwarding confirmed automatically.</p>`;
    html = /<body\b[^>]*>/i.test(html) ? html.replace(/<body\b[^>]*>/i, tag => tag + notice) : notice + html;
  }
  return html;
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
  const plain = cleanPlain(
    mail.text?.trim() ||
      decodeHTML(
        (mail.html ?? "")
          .replace(/<!--[\s\S]*?-->/g, "")
          .replace(/<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
          .replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
          .replace(/<\/(?:td|th)>/gi, " ")
          .replace(/<[^>]*>/g, ""),
      ).replaceAll("\u00a0", " "),
  );
  const confirmUrl = mail.confirmForwarding ? gmailConfirmUrl(plain, mail.html) : null;
  const confirmed = confirmUrl ? await confirmGmailForwarding(confirmUrl, fetcher) : false;
  const body = confirmed ? ["Forwarding confirmed automatically.", plain].filter(Boolean).join("\n\n") : plain;
  const text = [mail.subject, body].filter(Boolean).join("\n\n");
  const files = form.getAll("file") as File[];
  const rawHtml = mail.html?.trim();
  const inlinedIndices = new Set<number>();
  const cidToUrl = new Map<string, string>();
  const storedCidToFileIndex = new Map<string, number>();
  if (rawHtml && mail.contentIds?.length) {
    const cidIndex = new Map<string, number>();
    for (const [i, rawCid] of mail.contentIds.entries()) {
      const file = files[i];
      if (!rawCid || !file || !file.size || !isImage(file.type)) continue;
      const cid = normalizeCid(rawCid);
      if (cid) cidIndex.set(cid, i);
    }
    const cidCounts = new Map<string, number>();
    for (const match of rawHtml.matchAll(/\bcid:([^"'\s)<>]+)/gi)) {
      const cid = normalizeCid(match[1]);
      if (cidIndex.has(cid)) cidCounts.set(cid, (cidCounts.get(cid) ?? 0) + 1);
    }
    const toInline: Array<[string, number]> = [];
    let inlineTotal = 0;
    for (const [cid, count] of cidCounts) {
      const idx = cidIndex.get(cid)!;
      const effectiveSize = files[idx].size * count;
      if (files[idx].size <= maxInlineCidBytes && effectiveSize <= maxInlineCidBytes && inlineTotal + effectiveSize <= maxInlineCidTotal) {
        inlineTotal += effectiveSize;
        inlinedIndices.add(idx);
        toInline.push([cid, idx]);
      } else {
        storedCidToFileIndex.set(cid, idx);
      }
    }
    await Promise.all(
      toInline.map(async ([cid, idx]) => {
        const file = files[idx];
        const mime = file.type.split(";")[0].trim().toLowerCase();
        const b64 = Buffer.from(await file.arrayBuffer()).toString("base64");
        cidToUrl.set(cid, `data:${mime};base64,${b64}`);
      }),
    );
  }
  const attachments: File[] = [];
  const fileIndexToAttachmentIndex = new Map<number, number>();
  for (const [i, file] of files.entries()) {
    if (inlinedIndices.has(i)) continue;
    fileIndexToAttachmentIndex.set(i, attachments.length);
    attachments.push(file);
  }
  const photoIndices = new Set<number>();
  for (const idx of storedCidToFileIndex.values()) {
    const attIdx = fileIndexToAttachmentIndex.get(idx);
    if (attIdx !== undefined) photoIndices.add(attIdx);
  }
  if (rawHtml && !storedCidToFileIndex.size) {
    const preview = prepareEmailHtml(rawHtml, cidToUrl, confirmed);
    if (preview) requireThat(new TextEncoder().encode(preview).length <= maxPage, "Forwarded HTML exceeds 5 MB. Send a smaller message.");
  }
  const uploaded = await upload(env.FILES, space, attachments, text, photoIndices);
  let htmlKey: string | undefined;
  const cleanup = () => {
    const keys = uploaded.map(f => `${space}/${f.key}`);
    if (htmlKey) keys.push(`pages/${htmlKey}`);
    return keys.length ? env.FILES.delete(keys).catch(console.error) : Promise.resolve();
  };
  let result: Message;
  try {
    if (rawHtml) {
      for (const [cid, idx] of storedCidToFileIndex) {
        const attIdx = fileIndexToAttachmentIndex.get(idx);
        if (attIdx !== undefined && uploaded[attIdx]) cidToUrl.set(cid, `/api/photo/${space}/${uploaded[attIdx].key}`);
      }
      const prepared = prepareEmailHtml(rawHtml, cidToUrl, confirmed);
      if (prepared) {
        requireThat(new TextEncoder().encode(prepared).length <= maxPage, "Forwarded HTML exceeds 5 MB. Send a smaller message.");
        htmlKey = await savePage(env.FILES, space, prepared, "html", "email");
      }
    }
    if (store.duplicate(user, clientId)) {
      await cleanup();
      return;
    }
    result = store.post({
      channel,
      clientId,
      author: user,
      origin: "email",
      sender: mail.from ?? mail.sender,
      ...(htmlKey && { html: htmlKey }),
      at: store.now(),
      text: text.length > maxText ? text.slice(0, maxText - 1) + "…" : text,
      files: uploaded,
    });
  } catch (error) {
    await cleanup();
    throw error;
  }
  ctx.changed(result, "post");
}
