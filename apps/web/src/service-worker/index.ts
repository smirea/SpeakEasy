import { version } from "$app/environment";
import { immutable } from "$app/manifest";
import { self } from "$app/service-worker";
import { coversCache, filesCache } from "../lib/cacheNames.ts";

// Opens the app without a connection. The app itself keeps messages, lists and pages.
const appCache = `speakeasy:app:${version}`;
const shell = "/";
const shellWaitMs = 4000;
const filesKept = 300, coversKept = 600;
// Matches maxFile in @repo/shared without bundling shared modules into the service worker.
const largestFile = 20 * 1024 * 1024;

const isPage = (response: Response) => !!response.headers.get("content-type")?.startsWith("text/html");

/**
 * Loads a file that is never a page. The server used to answer a missing chunk with the app's HTML, which browsers
 * keep for a year, so a page in its place is fetched again past the HTTP cache. That also replaces the kept copy.
 */
async function load(request: Request) {
  const response = await fetch(request);
  return isPage(response) ? fetch(request, { cache: "reload" }) : response;
}

self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(appCache);
      await cache.add(shell);
      // Low Data Mode keeps only what the app loads anyway.
      const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
      if (!saving) await Promise.allSettled(immutable.map(async ({ path }) => {
        const request = new Request("/" + path.replace(/^\//, ""));
        const response = await load(request);
        if (response.status === 200 && !isPage(response)) await cache.put(request, response);
      }));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith("speakeasy:app:") && name !== appCache) await caches.delete(name);
      // Push can be enabled on a tab that predates the service worker.
      await self.clients.claim();
    })(),
  );
});

/** Everything kept this way has an address that never changes its content. */
async function keep(request: Request, name: string, limit = 0) {
  const cache = await caches.open(name);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await load(request);
  if (response.status === 200 && !isPage(response) && Number(response.headers.get("content-length") ?? 0) <= largestFile) {
    const copy = response.clone();
    // A full disk must not cost anyone the picture they are looking at.
    void cache.put(request, copy).then(async () => {
      if (!limit) return;
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map(key => cache.delete(key)));
    }).catch(() => {});
  }
  return response;
}

async function open(request: Request) {
  const page = fetch(request);
  const late = new Promise<undefined>(resolve => setTimeout(resolve, shellWaitMs));
  try {
    const response = await Promise.race([page, late]);
    if (response && response.status < 500) return response;
  } catch {
    // No connection.
  }
  return (await caches.match(shell, { cacheName: appCache })) ?? page;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  // Development builds nothing to keep.
  if (!immutable.length || request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) {
    const [, space] = /^\/api\/w\/([a-f0-9]{16})\/(?:file|preview-image)$/.exec(url.pathname) ?? [];
    const cover = url.searchParams.has("cover");
    if (space && (cover || request.destination === "image"))
      event.respondWith(cover ? keep(request, coversCache(space), coversKept) : keep(request, filesCache(space), filesKept));
    return;
  }
  if (request.mode === "navigate") event.respondWith(open(request));
  else if (url.pathname.startsWith("/_app/immutable/") || request.destination === "image") event.respondWith(keep(request, appCache));
});

self.addEventListener("push", event => {
  if (!event.data) return;
  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }
  const { title, body, space, channel, seq, url } = payload ?? {};
  if (!title) return;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: space + "/" + channel + "/" + seq,
      data: { url: url ?? "/?w=" + encodeURIComponent(space) + "&c=" + encodeURIComponent(channel) },
      icon: "/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const targetUrl = new URL(url, self.location.origin);
      const tab = tabs.find(client => client.url === targetUrl.href) ?? tabs[0];
      if (tab) {
        try {
          if (tab.url !== targetUrl.href) {
            tab.postMessage({ type: "navigate", url: targetUrl.pathname + targetUrl.search + targetUrl.hash });
          }
          return await tab.focus();
        } catch {
          // A tab can close or leave the app between matchAll and focus.
        }
      }
      return self.clients.openWindow(targetUrl.href);
    })(),
  );
});
