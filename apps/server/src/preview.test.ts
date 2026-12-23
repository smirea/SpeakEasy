import { fakeBucket } from "./fake-bucket.ts";
import { copyPhoto } from "./lookup.ts";
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { cachedLinkPreview, readPage, previewImage } from "./preview.ts";
import { Store } from "./store.ts";

const url = new URL("https://travel.example/rooms/42");

test("Previews prefer the first Open Graph values and resolve the image against the page base", async () => {
  const result = await readPage(`
    <title>Ordinary page</title><base href="../photos/">
    <meta name="twitter:title" content="Social card">
    <meta content="Room &amp; garden" property="og:title">
    <meta name="description" content="Stay &#9733; downtown">
    <meta property="og:image" content="garden.jpg?w=720&amp;h=480">
    <meta property="og:image" content="lobby.jpg">
  `, url);
  expect(result).toMatchObject({
    title: "Room & garden",
    description: "Stay ★ downtown",
    image: "https://travel.example/photos/garden.jpg?w=720&h=480",
  });
});

test("Preview images cannot point to local hosts, IP literals or URLs containing credentials", async () => {
  for (const src of ["//a.localhost./x", "http://127.1", "https://[::1]", "https://user@travel.example/x"]) {
    expect(await readPage(`<meta property="og:image" content="${src}">`, url)).toBeNull();
  }
});

test("Previews read the document title with or without an explicit head tag and ignore body or SVG titles", async () => {
  expect((await readPage(`<head><title>Page title</title></head><body><svg><title>Icon</title></svg></body>`, url))?.title)
    .toBe("Page title");
  expect((await readPage(`<!doctype html><title>NoHead</title><body><svg><title>Icon</title></svg>`, url))?.title)
    .toBe("NoHead");
  expect(await readPage(`<!doctype html><body><svg><title>Icon</title></svg></body>`, url)).toBeNull();
});

test("An image refused without a referrer retries with SpeakEasy origins, and only after a 403", async () => {
  const asked: (string | null)[] = [];
  const host = (allowed: string | null) => (async (_url, init) => {
    const referer = new Headers(init?.headers).get("referer");
    asked.push(referer);
    return allowed && referer !== allowed
      ? new Response("denied", { status: 403 })
      : new Response("png", { headers: { "content-type": "image/png" } });
  }) as typeof fetch;
  expect((await previewImage("https://places.example/photo?key=limited", host("https://speakeasy-artifacts.stf.lol/"))).status).toBe(200);
  expect(asked).toEqual([null, "https://speakeasy.stf.lol/", "https://speakeasy-artifacts.stf.lol/"]);
  asked.length = 0;
  expect((await previewImage("https://open.example/photo.png", host(null))).status).toBe(200);
  expect(asked).toEqual([null]);
});

test("Cached link previews serve hits for a day, retry misses after fifteen minutes and coalesce concurrent lookups", async () => {
  let now = 1_000_000;
  const db = new Database(":memory:");
  const store = new Store((q, ...args) => db.query(q).all(...args) as never, () => now);
  let calls = 0;
  const fetchHit = async () => {
    calls++;
    return { title: "Guide", site: "Travel", description: "Notes" };
  };
  const [a, b] = await Promise.all([
    cachedLinkPreview(store, "https://travel.example/guide#section", fetchHit),
    cachedLinkPreview(store, "https://travel.example/guide", fetchHit),
  ]);
  expect(a).toEqual(b);
  expect(calls).toBe(1);
  now += 23 * 3600_000;
  expect(await cachedLinkPreview(store, "https://travel.example/guide", fetchHit)).toEqual(a);
  expect(calls).toBe(1);
  now += 2 * 3600_000;
  expect(await cachedLinkPreview(store, "https://travel.example/guide", fetchHit)).toEqual(a);
  expect(calls).toBe(2);

  let missCalls = 0;
  const fetchMiss = async () => {
    missCalls++;
    return null;
  };
  expect(await cachedLinkPreview(store, "https://travel.example/missing", fetchMiss)).toBeNull();
  expect(missCalls).toBe(1);
  now += 10 * 60_000;
  expect(await cachedLinkPreview(store, "https://travel.example/missing", fetchMiss)).toBeNull();
  expect(missCalls).toBe(1);
  now += 10 * 60_000;
  expect(await cachedLinkPreview(store, "https://travel.example/missing", fetchMiss)).toBeNull();
  expect(missCalls).toBe(2);
  db.close();
});

test("A copied place photo follows public redirects without sharing the provider key", async () => {
  const { bucket } = fakeBucket();
  const source = "https://places.googleapis.com/v1/places/park/photos/garden/media";
  const get = (async (url, init) => {
    const key = new Headers(init?.headers).get("x-goog-api-key");
    if (url === source && key) return Response.redirect("https://images.example/garden");
    if (key) return new Response(null, { status: 403 });
    return new Response("GIF89a", { headers: { "content-type": "image/gif" } });
  }) as typeof fetch;
  expect(await copyPhoto(bucket, "one", source, "private", get)).toStartWith("file:");
});
