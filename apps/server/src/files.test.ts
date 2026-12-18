import { expect, test } from "bun:test";
import { eraseFiles } from "./files.ts";

test("Deleting a workspace removes only its uploads and its own shared page versions", async () => {
  const files = new Map([
    ["one/upload", {}],
    ["one-more/upload", {}],
    ["pages/first", { space: "one" }],
    ["pages/second", { space: "one-more" }],
    ["pages/third", { space: "one" }],
    ["pages/unknown", {}],
  ]);
  const bucket = {
    async list({ prefix, cursor = "" }: { prefix: string; cursor?: string }) {
      const matches = [...files.keys()].filter(key => key.startsWith(prefix) && key > cursor).sort();
      const objects = matches.slice(0, 2).map(key => ({ key, customMetadata: files.get(key) }));
      return { objects, truncated: matches.length > 2, cursor: objects.at(-1)?.key };
    },
    async delete(keys: string[]) {
      for (const key of keys) files.delete(key);
    },
  } as unknown as R2Bucket;
  await eraseFiles(bucket, "one");
  expect([...files.keys()]).toEqual(["one-more/upload", "pages/second", "pages/unknown"]);
});
