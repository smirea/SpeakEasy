import { decodeHTML, decodeHTMLAttribute } from "entities";
import { maxFile, type LinkPreview } from "@repo/shared";
import { publicHost } from "./outbound.ts";
import { isImage } from "./files.ts";
import type { Store } from "./store.ts";

export function webUrl(value: string, base?: URL) {
  if (!value || value.length > 4096 || !URL.canParse(value, base)) return;
  const url = new URL(value, base);
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password || !publicHost(url)) return;
  url.hash = "";
  return url;
}

const site = "https://speakeasy.stf.lol";
// Google Places/Maps photo keys may be restricted to the app or frame origins.
const imageReferrers = [
  "https://speakeasy.stf.lol/",
  "https://speakeasy-artifacts.stf.lol/",
  "https://speakeasy-pages.stf.lol/",
];

async function load(value: string, image = false, get: typeof fetch = fetch, initialHeaders?: Record<string, string>) {
  const signal = AbortSignal.timeout(6000);
  let url = webUrl(value);
  const initial = url?.href;
  const ask = (url: URL, referer?: string) => get(url.href, {
    signal,
    redirect: "manual",
    headers: {
      accept: image ? "image/avif,image/webp,image/png,image/jpeg,image/gif" : "text/html",
      "user-agent": `SpeakEasy/1.0 (+${site})`,
      ...(referer && { referer }),
      ...(initial === url.href && initialHeaders),
    },
  });
  // Validate each hop and never forward the workspace session to a linked site.
  for (let hop = 0; url && hop <= 4; hop++) {
    let res = await ask(url);
    // An image key limited to SpeakEasy origins answers only requests naming that site.
    // Other hosts keep getting no referrer.
    if (image && res.status === 403) {
      for (const referer of imageReferrers) {
        await res.body?.cancel();
        res = await ask(url, referer);
        if (res.status !== 403) break;
      }
    }
    const type = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    const length = Number(res.headers.get("content-length"));
    if (res.ok && res.body && (image ? isImage(type) : type === "text/html")) {
      return { url, body: res.body, type, length: Number.isFinite(length) ? length : null };
    }
    await res.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(res.status)) return;
    url = webUrl(res.headers.get("location") ?? "", url);
  }
}

export async function readPage(html: string, url: URL): Promise<LinkPreview | null> {
  const tags = new Map<string, string>();
  let title = "";
  let inTitle = false;
  let capturedTitle = false;
  let pastHead = false;
  let base: URL | undefined;
  await new HTMLRewriter()
    .on("base[href]", {
      element(el) {
        base ??= webUrl(decodeHTMLAttribute(el.getAttribute("href")!), url);
      },
    })
    .on("body, svg", {
      element() {
        pastHead = true;
      },
    })
    .on("title", {
      element(el) {
        if (capturedTitle || pastHead) return;
        inTitle = true;
        el.onEndTag(() => {
          inTitle = false;
          capturedTitle = true;
        });
      },
      text(chunk) {
        if (inTitle) title += chunk.text;
      },
    })
    .on("meta[content]", {
      element(el) {
        const name = (el.getAttribute("property") || el.getAttribute("name"))?.trim().toLowerCase();
        const value = el.getAttribute("content")!.trim();
        if (name && value && !tags.has(name)) tags.set(name, decodeHTMLAttribute(value));
      },
    })
    .transform(new Response(html)).text();

  const clean = (text: string, limit: number) => text.replace(/\s+/g, " ").trim().slice(0, limit);
  const headline = clean(tags.get("og:title") || tags.get("twitter:title") || decodeHTML(title), 240);
  const description = clean(tags.get("og:description") || tags.get("twitter:description") || tags.get("description") || "", 512);
  const site = clean(tags.get("og:site_name") || "", 80);
  const image = ["og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"]
    .map(name => webUrl(tags.get(name) ?? "", base ?? url)?.href).find(Boolean);
  if (!headline && !description && !image) return null;
  return { title: headline, site, description, image };
}

export async function linkPreview(value: string, get: typeof fetch = fetch) {
  try {
    const page = await load(value, false, get);
    if (!page) return null;
    // Large pages often put the whole application state after the head.
    const decoder = new TextDecoder();
    let html = "";
    let remaining = 1024 * 1024;
    for await (const chunk of page.body) {
      const start = Math.max(0, html.length - 7);
      html += decoder.decode(chunk.subarray(0, remaining), { stream: true });
      remaining -= chunk.byteLength;
      const end = html.slice(start).search(/<\/head>/i);
      if (end >= 0) {
        html = html.slice(0, start + end);
        break;
      }
      if (remaining <= 0) break;
    }
    html += decoder.decode();
    return await readPage(html, page.url);
  } catch {
    return null;
  }
}

const inFlight = new Map<string, Promise<LinkPreview | null>>();

export async function cachedLinkPreview(
  store: Store,
  value: string,
  fetcher: (url: string) => Promise<LinkPreview | null> = url => linkPreview(url),
) {
  const normalized = webUrl(value)?.href;
  if (!normalized) return null;
  const cached = store.cachedPreview(normalized);
  if (cached.hit) return cached.value;
  let pending = inFlight.get(normalized);
  if (!pending) {
    pending = fetcher(normalized).finally(() => {
      if (inFlight.get(normalized) === pending) inFlight.delete(normalized);
    });
    inFlight.set(normalized, pending);
  }
  const result = await pending;
  store.savePreview(normalized, result);
  return result;
}

export async function previewImage(value: string, get: typeof fetch = fetch, limit = maxFile, initialHeaders?: Record<string, string>) {
  const image = await load(value, true, get, initialHeaders).catch(() => null);
  if (!image) return new Response(null, { status: 404 });
  if (image.length !== null && image.length > limit) {
    await image.body.cancel();
    return new Response(null, { status: 413 });
  }
  let remaining = limit;
  const body = image.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      remaining -= chunk.byteLength;
      if (remaining < 0) controller.error(new Error("Image exceeds the size limit."));
      else controller.enqueue(chunk);
    },
  }));
  return new Response(body, { headers: {
    "Content-Type": image.type,
    "Cache-Control": "private, max-age=86400",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    "X-Content-Type-Options": "nosniff",
  } });
}
