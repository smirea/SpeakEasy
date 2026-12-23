import { maxAvatar, maxFile, maxPage, maxText, type FileRef } from "@repo/shared";
import { Problem, requireThat } from "./db.ts";
import { frameCopy, frameResponse } from "./frame.ts";
import type { Store } from "./store.ts";

const downloadTokenTtlMs = 10 * 60_000;

async function downloadHmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createDownloadToken(store: Store, space: string, fileKey: string) {
  let secret = store.setting("download_secret");
  if (!secret) {
    secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
    store.setSetting("download_secret", secret);
  }
  const expiresAt = store.now() + downloadTokenTtlMs;
  const key = await downloadHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${space}:${fileKey}:${expiresAt}`));
  return { token: `${expiresAt}.${Buffer.from(sig).toString("base64url")}`, expiresAt };
}

export async function verifyDownloadToken(store: Store, space: string, fileKey: string, token: string) {
  const secret = store.setting("download_secret");
  if (!secret) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const expiresAt = Number(token.slice(0, dot));
  const rawSig = token.slice(dot + 1);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= store.now() || !/^[A-Za-z0-9_-]{43}$/.test(rawSig)) {
    return false;
  }
  const key = await downloadHmacKey(secret);
  return crypto.subtle.verify(
    "HMAC",
    key,
    Buffer.from(rawSig, "base64url"),
    new TextEncoder().encode(`${space}:${fileKey}:${expiresAt}`),
  );
}

function mimeType(type: string) {
  return type.split(";")[0].trim().toLowerCase();
}

export function isImage(type: string) {
  return /^image\/(png|jpeg|gif|webp|avif)$/.test(mimeType(type));
}

export function hasImageSignature(bytes: Uint8Array, type: string) {
  const mime = mimeType(type);
  const header = String.fromCharCode(...bytes.subarray(0, 64));
  return (
    (mime === "image/png" && header.startsWith("\x89PNG\r\n\x1a\n")) ||
    (mime === "image/jpeg" && header.startsWith("\xff\xd8\xff")) ||
    (mime === "image/gif" && /^GIF8[79]a/.test(header)) ||
    (mime === "image/webp" && header.startsWith("RIFF") && header.startsWith("WEBP", 8)) ||
    (mime === "image/avif" && header.startsWith("ftyp", 4) && /avi[fs]/.test(header))
  );
}

export function decodeBase64(value: string) {
  const clean = value.replace(/\s+/g, "");
  requireThat(/^[A-Za-z0-9+/]*={0,2}$/.test(clean) && clean.length % 4 === 0, "Invalid base64 data.");
  return new Uint8Array(Buffer.from(clean, "base64"));
}

export async function uploadAvatar(bucket: R2Bucket, space: string, bytes: Uint8Array, type: string) {
  // API clients can skip the browser's image decoder. Check the signature before replacing a working avatar.
  const mime = mimeType(type);
  requireThat(
    bytes.byteLength <= maxAvatar && hasImageSignature(bytes, mime),
    "Choose a PNG, JPEG, GIF, WebP or AVIF image under 10 MB.",
  );
  const key = crypto.randomUUID();
  await bucket.put(`${space}/${key}`, bytes, { customMetadata: { name: "avatar", type: mime } });
  return key;
}

export async function upload(bucket: R2Bucket, space: string, files: File[], emailText?: string): Promise<FileRef[]> {
  requireThat(
    files.length <= 10 &&
      files.every(f => f instanceof File && (emailText !== undefined || f.size > 0) && f.size <= maxFile),
    "Attach up to 10 files, each at most 20 MB.",
  );
  // The server's full-text copy is separate from the sender's attachment allowance.
  if (emailText && emailText.length > maxText) {
    const copy = new File([emailText], "email.txt", { type: "text/plain" });
    requireThat(copy.size <= maxFile, "Email body exceeds 20 MB limit.");
    files = [...files, copy];
  }
  return Promise.all(
    files.map(async file => {
      const key = crypto.randomUUID();
      const type = file.type || "application/octet-stream";
      const name = file.name.replace(/[\p{Cc}/\\]/gu, "_").slice(0, 200) || "attachment";
      await bucket.put(`${space}/${key}`, file.size ? file.stream() : null, { customMetadata: { name, type } });
      return { key, type, size: file.size, name };
    }),
  );
}

export async function download(
  bucket: R2Bucket,
  space: string,
  key: string,
  headers?: Headers,
  cacheControl = "private, max-age=31536000, immutable",
) {
  const path = `${space}/${key}`;
  // Audio players probe with small byte ranges. R2 may silently return the full file for invalid ones.
  const match = headers?.get("range")?.match(/^bytes=(\d*)-(\d*)$/i);
  let range: { offset: number; length: number } | undefined;
  if (match && (match[1] || match[2])) {
    const info = await bucket.head(path);
    requireThat(info, "File not found.", 404);
    const { size } = info;
    const offset = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (offset > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    range = { offset, length: end - offset + 1 };
  }
  const file = await bucket.get(path, { range });
  requireThat(file, "File not found.", 404);
  const type = mimeType(file.customMetadata?.type ?? "");
  const name = encodeURIComponent(file.customMetadata?.name ?? "attachment").replaceAll("'", "%27");
  const inline = isImage(type) || /^audio\/(mp4|webm|mpeg|ogg|wav)$/.test(type);
  const { offset, length } = range ?? { offset: 0, length: file.size };
  return new Response(file.body, {
    status: range ? 206 : 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Length": String(length),
      ...(range && { "Content-Range": `bytes ${offset}-${offset + length - 1}/${file.size}` }),
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
      "Cache-Control": cacheControl,
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function statFile(bucket: R2Bucket, space: string, key: string) {
  const info = await bucket.head(`${space}/${key}`);
  requireThat(info, "File not found.", 404);
  return {
    size: info.size,
    name: info.customMetadata?.name ?? "attachment",
    type: mimeType(info.customMetadata?.type ?? "") || "application/octet-stream",
  };
}

export async function readFile(
  bucket: R2Bucket,
  space: string,
  key: string,
  range?: { offset: number; length: number },
) {
  const file = await bucket.get(`${space}/${key}`, range ? { range } : undefined);
  requireThat(file, "File not found.", 404);
  return {
    file,
    size: file.size,
    name: file.customMetadata?.name ?? "attachment",
    type: mimeType(file.customMetadata?.type ?? "") || "application/octet-stream",
  };
}

// Each immutable version gets its own capability. The frame origin never receives a session.
export async function savePage(
  bucket: R2Bucket,
  space: string,
  text: string,
  format: string,
  kind: "card" | "artifact",
) {
  requireThat(new TextEncoder().encode(text).length <= maxPage, "Keep pages under 5 MB.");
  const key = crypto.randomUUID();
  await bucket.put(`pages/${key}`, text, { customMetadata: { space, format, kind } });
  return key;
}

export async function content(bucket: R2Bucket, space: string, key: string) {
  const page = await bucket.get(`pages/${key}`);
  if (!page || page.customMetadata?.space !== space) {
    await page?.body?.cancel();
    throw new Problem("Page not found.", 404);
  }
  return new Response(page.body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function renderPage(bucket: R2Bucket, key: string, artifact: boolean, prod = false, copy = false) {
  const page = await bucket.get(`pages/${key}`);
  const expected = artifact ? "artifact" : "card";
  if (!page || page.customMetadata?.format !== "html" || (page.customMetadata.kind && page.customMetadata.kind !== expected)) {
    await page?.body?.cancel();
    return new Response("Page not found", { status: 404 });
  }
  const html = await page.text();
  return copy ? frameCopy(html, artifact) : frameResponse(html, artifact, prod);
}

/** Deletes objects nothing points at any more. The change that dropped them is already saved, so a failure only leaves them behind. */
export async function discard(bucket: R2Bucket, space: string, { files = [], pages = [] }: { files?: string[]; pages?: string[] }) {
  const keys = [...files.map(key => `${space}/${key}`), ...pages.map(key => `pages/${key}`)];
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000)).catch(console.error);
}

// Frame capabilities use global keys. Prefer deleting known workspace page keys directly and fall back to scanning on retries.
export async function eraseFiles(bucket: R2Bucket, space: string, pageKeys?: Iterable<string>) {
  const prefixes = pageKeys ? [space + "/"] : [space + "/", "pages/"];
  for (const prefix of prefixes) {
    let cursor: string | undefined;
    do {
      const page = await bucket.list({ prefix, cursor, ...(prefix === "pages/" && { include: ["customMetadata"] }) });
      const keys = page.objects
        .filter(file => prefix !== "pages/" || file.customMetadata?.space === space)
        .map(file => file.key);
      if (keys.length) await bucket.delete(keys);
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  if (pageKeys) {
    const keys = [...new Set(pageKeys)].map(key => `pages/${key}`);
    for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
  }
}
