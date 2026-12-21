import { expect, test } from "bun:test";
import { metadata } from "./preview.ts";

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

test("Previews read only the head title and ignore SVG titles in the body", async () => {
  const result = await metadata(`<head><title>Page title</title></head><body><svg><title>Icon</title></svg></body>`, url);
  expect(result?.title).toBe("Page title");
});
