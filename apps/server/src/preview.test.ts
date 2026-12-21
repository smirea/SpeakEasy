import { expect, test } from "bun:test";
import { metadata, previewImage } from "./preview.ts";

const url = new URL("https://travel.example/rooms/42");

test("Previews prefer the first Open Graph values and resolve the image against the page base", async () => {
  const result = await metadata(`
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
    expect(await metadata(`<meta property="og:image" content="${src}">`, url)).toBeNull();
  }
});

test("Previews read the document title with or without an explicit head tag and ignore body or SVG titles", async () => {
  expect((await metadata(`<head><title>Page title</title></head><body><svg><title>Icon</title></svg></body>`, url))?.title)
    .toBe("Page title");
  expect((await metadata(`<!doctype html><title>NoHead</title><body><svg><title>Icon</title></svg>`, url))?.title)
    .toBe("NoHead");
  expect(await metadata(`<!doctype html><body><svg><title>Icon</title></svg></body>`, url)).toBeNull();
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
