import { expect, test } from "bun:test";
import { eraseFiles, renderPage, savePage } from "./files.ts";
import { servePage } from "./pages.ts";

test("Deleting a workspace removes only its uploads and its own shared page versions", async () => {
  const files = new Map([
    ["one/upload", {}],
    ["one-more/upload", {}],
    ["pages/first", { space: "one" }],
    ["pages/second", { space: "one-more" }],
    ["pages/third", { space: "one" }],
    ["pages/unknown", {}],
  ]);
  const listed: string[] = [];
  const bucket = {
    async head(key: string) { return { customMetadata: files.get(key) }; },
    async list({ prefix, cursor = "" }: { prefix: string; cursor?: string }) {
      listed.push(prefix);
      const matches = [...files.keys()].filter(key => key.startsWith(prefix) && key > cursor).sort();
      const objects = matches.slice(0, 2).map(key => ({ key, customMetadata: files.get(key) }));
      return { objects, truncated: matches.length > 2, cursor: objects.at(-1)?.key };
    },
    async delete(keys: string[]) {
      for (const key of keys) files.delete(key);
    },
  } as unknown as R2Bucket;
  await eraseFiles(bucket, "one", ["first", "second", "third", "unknown"]);
  expect(listed).toEqual(["one/"]);
  expect([...files.keys()]).toEqual(["one-more/upload", "pages/second", "pages/unknown"]);
  // Without known page keys (e.g. retry after DO wipe), fall back to scanning pages/ metadata.
  files.set("pages/straggler", { space: "one" });
  await eraseFiles(bucket, "one");
  expect([...files.keys()]).toEqual(["one-more/upload", "pages/second", "pages/unknown"]);
});

test("Card pages cannot render on the artifact origin and artifact pages cannot render on the card origin", async () => {
  const objects = new Map<string, { text: string; customMetadata?: Record<string, string> }>();
  const bucket = {
    async put(key: string, value: string, opts?: { customMetadata?: Record<string, string> }) {
      objects.set(key, { text: value, customMetadata: opts?.customMetadata });
    },
    async get(key: string) {
      const found = objects.get(key);
      return found ? { customMetadata: found.customMetadata, async text() { return found.text; } } : null;
    },
  } as unknown as R2Bucket;
  const cardKey = await savePage(bucket, "one", "<p>card</p>", "html", "card");
  const emailKey = await savePage(bucket, "one", "<p>receipt</p>", "html", "email");
  const artifactKey = await savePage(bucket, "one", "<p>artifact</p>", "html", "artifact");
  objects.set("pages/legacy", { text: "<p>legacy</p>", customMetadata: { space: "one", format: "html" } });

  const inlineRes = await renderPage(bucket, cardKey, false);
  expect(inlineRes.status).toBe(200);
  expect(await inlineRes.text()).toContain('speakeasyKind = "inline"');
  expect((await renderPage(bucket, cardKey, true)).status).toBe(404);
  const emailRes = await renderPage(bucket, emailKey, false);
  expect(emailRes.status).toBe(200);
  const emailHtml = await emailRes.text();
  expect(emailHtml).toContain("<p>receipt</p>");
  expect(emailHtml).not.toContain("/blocks.js");
  expect((await renderPage(bucket, emailKey, true)).status).toBe(404);
  const artifactRes = await renderPage(bucket, artifactKey, true);
  expect(artifactRes.status).toBe(200);
  expect(await artifactRes.text()).toContain('speakeasyKind = \\"artifact\\"');
  expect((await renderPage(bucket, artifactKey, false)).status).toBe(404);
  expect((await renderPage(bucket, "legacy", false)).status).toBe(200);
  expect((await renderPage(bucket, "legacy", true)).status).toBe(200);
});

test("a card is kept only under an address that names the web build", async () => {
  const bucket = { get: async () => ({ customMetadata: { format: "html", kind: "card" }, text: async () => "<p>card</p>" }) } as unknown as R2Bucket;
  const cached = async (query: string) =>
    (await servePage(new Request(`https://pages.test/api/page/${crypto.randomUUID()}${query}`), bucket, false)).headers.get("Cache-Control");
  expect(await cached("?v=build")).toContain("immutable");
  expect(await cached("")).toContain("no-cache");
});
