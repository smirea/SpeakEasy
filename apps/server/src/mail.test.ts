import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { maxText } from "@repo/shared";
import { receiveMail, type Context } from "./actions.ts";
import { Store } from "./store.ts";

test("Forwarded mail keeps all ten attachments including empty files and the full body exactly once", async () => {
  const db = new Database(":memory:");
  const store = new Store(
    (sql, ...args) => db.query(sql).all(...args) as never,
    () => 1000,
  );
  const sender = "kim@example.org";
  const author = store.addMember("kim", "Kim", "human", sender);
  const channel = store.state(author.id).channels[0].id;
  const saved = new Map<string, string>();
  const ctx = {
    store,
    space: "workspace",
    changed() {},
    env: {
      FILES: {
        async put(key: string, body: ReadableStream | null) {
          saved.set(key, await new Response(body).text());
        },
      },
    },
  } as unknown as Context;
  const form = new FormData();
  const body = "x".repeat(maxText + 1);
  const mail = {
    sender,
    channel: ctx.space + "." + channel,
    id: "a".repeat(64),
    subject: "Trip",
    html: `<img src="https://example.org/pixel"><p>${body}</p>`,
  };
  for (let i = 0; i < 10; i++) form.append("file", new File(["x".repeat(i)], i + ".txt"));
  form.set("email", JSON.stringify({ ...mail, sender: "unknown@example.org" }));
  await expect(receiveMail(form, ctx)).rejects.toThrow();
  expect(saved.size).toBe(0);
  form.set("email", JSON.stringify(mail));
  await receiveMail(form, ctx);
  await receiveMail(form, ctx);
  const history = store.history(channel);
  expect(history).toHaveLength(1);
  const [message] = history;
  expect(message).toMatchObject({ author: author.id, sender, origin: "email" });
  expect(message.text.length).toBeLessThanOrEqual(maxText);
  expect(message.files).toHaveLength(11);
  const files = Object.fromEntries(message.files.map(file => [file.name, saved.get(ctx.space + "/" + file.key)]));
  expect(files["0.txt"]).toBe("");
  expect(files["9.txt"]).toBe("x".repeat(9));
  expect(files["email.txt"]).toBe("Trip\n\n" + body);
});
