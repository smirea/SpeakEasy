import { standalonePage, type FrameAssets, type Session } from "@repo/shared";
import { artifactOrigin, cached, cardOrigin, onForget, remember } from "./api.ts";
import { coversCache, filesCache, pagesCache } from "./cacheNames.ts";

// Pages and cards a person may want without a connection. They stay on this origin: the one pages are served from is
// shared by the pages of every workspace, so anything kept there could be read by any of them.

const assetsCache = "speakeasy:frame";
const assetNames = { script: "/theme.js", style: "/theme.css", blocks: "/blocks.js" };
/** Pages come with setup that has to match the scripts next to them, so both are saved again for a new version of the app. */
const build = `v=${__BUILD__}`;

/** The browser was told to save data, so nothing loads ahead of time. */
export const savesData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

export const pageCopyUrl = (key: string, artifact: boolean) =>
  `${artifact ? artifactOrigin : cardOrigin}/api/page/${key}?copy&${build}`;

async function load(cache: Cache, url: string) {
  const saved = await cache.match(url);
  if (saved) return saved;
  const response = await fetch(url);
  if (response.ok) await cache.put(url, response.clone());
  return response;
}

/** What a text page says, from the saved copy if there is one. A version of a page never changes. */
export async function pageText(space: string, url: string) {
  const response = "caches" in window ? await load(await caches.open(pagesCache(space)), url) : await fetch(url);
  if (!response.ok) throw new Error("Page unavailable");
  return response.text();
}

/** Keeps these ready to open without a connection, and drops the ones nobody needs any more. */
export async function savePages(space: string, urls: string[]) {
  if (!("caches" in window)) return;
  const pages = await caches.open(pagesCache(space));
  for (const url of urls) await load(pages, url);
  const assets = await caches.open(assetsCache);
  for (const name of Object.values(assetNames)) await load(assets, `${artifactOrigin}${name}?${build}`);
  const wanted = new Set([...urls, ...Object.values(assetNames).map(name => `${artifactOrigin}${name}?${build}`)].map(url => new URL(url, location.href).href));
  for (const cache of [pages, assets])
    for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request);
}

/** A saved page or card as one document that needs no connection, if this browser has it. */
export async function savedPage(space: string, key: string, artifact: boolean) {
  if (!("caches" in window)) return;
  const find = async (name: string, url: string) => (await (await caches.open(name)).match(url, { ignoreSearch: true }))?.text();
  const [copy, script, style, blocks] = await Promise.all([
    find(pagesCache(space), pageCopyUrl(key, artifact)),
    ...Object.values(assetNames).map(name => find(assetsCache, artifactOrigin + name)),
  ]);
  return copy && script && style && blocks ? standalonePage(copy, { script, style, blocks } satisfies FrameAssets) : undefined;
}

export async function dropSaved(space?: string) {
  if (!("caches" in window)) return;
  const names = space ? [pagesCache(space), filesCache(space), coversCache(space)] : (await caches.keys()).filter(name => /^speakeasy:(pages|files|covers):/.test(name));
  await Promise.all(names.map(name => caches.delete(name)));
}

onForget(() => void dropSaved());

/** Drops a workspace this person can no longer open, with everything kept of it. */
export function forgetSpace(user: string, space: string) {
  const session = cached<Session>("session");
  if (session) remember("session", { ...session, spaces: session.spaces.filter(({ id }) => id !== space) });
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`speakeasy:room:${user}:${space}`)) localStorage.removeItem(key);
  } catch {
    /* Nothing was kept. */
  }
  void dropSaved(space);
}
